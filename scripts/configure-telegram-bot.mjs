#!/usr/bin/env node
import { readFile } from 'node:fs/promises';

function parseArgs(argv) {
  const args = {
    token: '',
    healthcheckUrl: '',
    commandsFile: '',
    webhookSecret: '',
    clearScopedFirst: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key?.startsWith('--')) {
      continue;
    }

    if (key === '--clear-scoped-first') {
      args.clearScopedFirst = true;
      continue;
    }

    if (!value || value.startsWith('--')) {
      throw new Error(`Missing value for ${key}`);
    }

    if (key === '--token') {
      args.token = value;
      i += 1;
    } else if (key === '--healthcheck-url') {
      args.healthcheckUrl = value;
      i += 1;
    } else if (key === '--commands-file') {
      args.commandsFile = value;
      i += 1;
    } else if (key === '--webhook-secret') {
      args.webhookSecret = value;
      i += 1;
    }
  }

  if (!args.token) {
    throw new Error('--token is required');
  }

  if (!args.healthcheckUrl) {
    throw new Error('--healthcheck-url is required');
  }

  if (!args.commandsFile) {
    throw new Error('--commands-file is required');
  }

  return args;
}

const COMMAND_SCOPES = [
  { name: 'default', payload: { scope: { type: 'default' } } },
  { name: 'all_private_chats', payload: { scope: { type: 'all_private_chats' } } },
  { name: 'all_group_chats', payload: { scope: { type: 'all_group_chats' } } },
];

function buildWebhookUrl(healthcheckUrl) {
  const url = new URL(healthcheckUrl);
  const withoutHealth = url.pathname.replace(/\/health\/?$/, '');
  url.pathname = `${withoutHealth}/telegram/domestique/webhook`;
  return url.toString();
}

async function telegramApi(token, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Telegram ${method} failed with status ${response.status}`);
  }

  const json = await response.json();
  if (!json.ok) {
    throw new Error(`Telegram ${method} failed: ${json.description ?? 'unknown error'}`);
  }

  return json;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const webhookUrl = buildWebhookUrl(args.healthcheckUrl);
  const commandsText = await readFile(args.commandsFile, 'utf8');
  const commands = JSON.parse(commandsText);

  if (!Array.isArray(commands) || commands.length === 0) {
    throw new Error('Commands file must contain a non-empty array');
  }

  await telegramApi(args.token, 'setWebhook', {
    url: webhookUrl,
    allowed_updates: ['message', 'edited_message', 'callback_query'],
    ...(args.webhookSecret ? { secret_token: args.webhookSecret } : {}),
  });

  if (args.clearScopedFirst) {
    for (const scope of COMMAND_SCOPES) {
      await telegramApi(args.token, 'deleteMyCommands', scope.payload);
    }
  }

  for (const scope of COMMAND_SCOPES) {
    await telegramApi(args.token, 'setMyCommands', {
      commands,
      ...scope.payload,
    });
  }

  console.log(`Configured Telegram webhook: ${webhookUrl}`);
  if (args.clearScopedFirst) {
    console.log('Cleared Telegram commands for scopes: default, all_private_chats, all_group_chats');
  }
  console.log(
    `Configured ${commands.length} Telegram commands for scopes: default, all_private_chats, all_group_chats.`,
  );
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Failed to configure Telegram bot: ${message}`);
  process.exitCode = 1;
}

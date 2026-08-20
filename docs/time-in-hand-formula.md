# Time In Hand Formula - Supporting Negative Values

## The Problem
Excel's default time format `[h]:mm:ss` doesn't display negative time values correctly. When a rider is behind schedule, the "time in hand" becomes negative, which Excel typically hides or displays incorrectly.

## Solution: Custom Number Format

**For cells containing the time-in-hand duration:**

1. **Select the cells** with time-in-hand values
2. **Right-click** → Format Cells
3. **Go to Number tab** → Category: **Custom**
4. **Enter this custom format:**
   ```
   -[h]:mm:ss;[h]:mm:ss
   ```

This format:
- Shows negative durations with a **minus sign**: `-2:45:30` (2 hours 45 mins behind)
- Shows positive durations normally: `3:15:00` (3 hours 15 mins ahead)

### Alternative Format (with Day Support)
If you need durations longer than 24 hours:
```
-[hh]:mm:ss;[hh]:mm:ss
```

---

## Formula Approach (If Custom Format Alone Isn't Enough)

If you need more control, use this formula to create a text representation:

### Simple Text Duration Formula
```excel
=IF(ABS(time_value)<1, 
    IF(time_value<0, 
       "-" & TEXT(ABS(time_value), "[h]:mm:ss"), 
       TEXT(time_value, "[h]:mm:ss")
    ),
    IF(time_value<0,
       "-" & INT(ABS(time_value)*24) & ":" & TEXT(MOD(ABS(time_value), 1/24), "mm:ss"),
       INT(time_value*24) & ":" & TEXT(MOD(time_value, 1/24), "mm:ss")
    )
)
```

### Simpler Version (for Excel 2016+)
```excel
=TEXT(ABS(time_value), "[h]:mm:ss") & IF(time_value<0, " behind", IF(time_value>0, " ahead", ""))
```

Result examples:
- `2:45:30 behind` (behind schedule)
- `3:15:00 ahead` (ahead of schedule)
- `0:00:00` (on time)

---

## Practical Excel Example

For Borders & Flatlands controls, if your formula is:
```excel
=L2-K2
```
(Where L2 = scheduled arrival time, K2 = actual elapsed time)

You can either:

**Option A:** Apply the custom format `-[h]:mm:ss;[h]:mm:ss` to the result cells ✅ (Simplest)

**Option B:** Wrap it in TEXT():
```excel
=TEXT(L2-K2, "-[h]:mm:ss;[h]:mm:ss")
```

**Option C:** Create a display formula:
```excel
=IF(L2-K2<0, "-" & TEXT(ABS(L2-K2), "[h]:mm:ss"), TEXT(L2-K2, "[h]:mm:ss"))
```

---

## Testing
1. Create a test cell with: `=TIME(2,45,30)` → shows `2:45:30`
2. Create another: `=TIME(2,45,30)*-1` → should show `-2:45:30` with custom format applied

Then verify your "time in hand" column displays both positive and negative values correctly.

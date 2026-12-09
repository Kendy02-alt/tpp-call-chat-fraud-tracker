# Chat_Call_Tracker tab — structure

Google Sheet: **Order Control Monitoring System** (`1DLpMwiA8t-oUS6x9TVe90cbEUltBOe63_IgsRNaL7y0`), tab `Chat_Call_Tracker`.

- Row 1: title · Row 2: summary formula · Row 3: note · **Row 4: headers** · data from row 5.
- A basic filter covers the header row and data. Format column A as plain text so 18-digit order IDs keep every digit.
- Columns marked *(auto)* hold an `ARRAYFORMULA` in the header row. Never paste values over them.

| Col | Header | Notes |
|---|---|---|
| A | Order ID | Text |
| B | TikTok Username | |
| C | Order Day (auto, for filtering) | *(auto)* date part of D |
| D | Order Date | `m/d/yyyy h:mm AM/PM`, Philippine time |
| E | Customer Name | Masked by TikTok on canceled/completed orders |
| F | Contact Number | Masked by TikTok on canceled/completed orders |
| G | Affiliate | |
| H | Product / Quantity | |
| I | Order Amount (PHP) | |
| J | TikTok Order Status | Awaiting shipment, Awaiting collection, Unpaid, In transit, Delivered, Completed, Canceled |
| K | Status Checked On | Last time the order was re-checked in Seller Center. Drives the dashboard's Updated / Not updated badge |
| L | Chat Message Sent | |
| M | Replied on Chat | Checkbox |
| N | Customer Answer | YES / NO |
| O | Called | Checkbox |
| P | Call Date & Time | |
| Q | Call Result | Confirmed · Denied · No Answer · Cannot Be Reached · Wrong Number |
| R | Call Check (auto) | *(auto)* see formula below |
| S | Next Action (auto) | *(auto)* None: order canceled · None: already shipped · Customer denied: cancel and document · Confirmed: release for shipping · Record the call result · Call again: \<result\> · Call the customer |
| T | Remarks | |
| U | Verified By | Dropdown: KENNEDY, IAN (other values allowed) |

## Formulas

C4:

```
={"Order Day (auto, for filtering)";ARRAYFORMULA(IF(D5:D="",,INT(D5:D)))}
```

R4:

```
={"Call Check (auto)";ARRAYFORMULA(IF(A5:A="",,IF(J5:J="Canceled","CANCELED",IF(O5:O,"✓ CALLED",IF(REGEXMATCH(J5:J,"In transit|Delivered|Completed"),"✗ NO CALL (shipped)","✗ NO CALL")))))}
```

## Data rules

- TikTok Seller Center access is **read-only**: export and read orders, never modify, cancel, confirm or process them.
- Call results come from the BTY extraction workbook. Call dates there can be date serials, time-only fractions or free text. Parse to date + time when both exist. If there's only a date, enter the date. If there's only a time, leave P blank and note the time in Remarks.

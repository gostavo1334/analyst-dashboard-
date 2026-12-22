# Dashboard Rules

Business and calculation rules for the Metfone Express Business Dashboard. Version: 22 December 2026.

Rules in sections 1 to 8 are in force. Section 9 lists settings still waiting for confirmation from Mr Khải.

## 1. Data rules

1. **Orders received** come from the RECEIVED ORDERS REPORT (`Revenue` folder), by order creation time.
2. **Orders delivered** come from the DELIVERED ORDERS REPORT (`Dropoff` folder), by delivery time.
3. Check cell A1 of both files before every build. The two reports have the same columns and are easy to swap.
4. Use one file per month. Daily exports are cumulative, so take only the latest.
5. **CVT (transport) orders are excluded** by default. Some tabs have a switch to include them.
6. **Revenue excludes VAT:** source amount ÷ 1.1. Divide once only.
7. COD money is not revenue.
8. Do not share a dashboard until the check reports a match with the source files.

## 2. Branch rules

1. There are 23 branches: 22 provincial branches and MEC.
2. Merged codes: TBK → CHA, PAI → BAT, KEP → KAM.
3. **MEC** holds all Mega orders (source code MEGA). It has results only, no plan.
4. MEC always stays at the bottom of branch tables, whatever the sorting.

## 3. Channel rules

The 4th character of the sending outlet code decides the channel.

| Character | Channel |
|---|---|
| P | Service Point (post office) |
| A | Agent |
| S | Showroom |
| Other | Other; currently only MEC |

## 4. Plan and comparison rules

1. Daily and monthly order plans come from the `Target` sheet of the Master Daily Report.
2. Daily revenue plan = planned orders × $1.67.
3. Agent and showroom plans are set per branch, not per outlet.
4. Completion rate = actual ÷ plan.

| Comparison | Compared with |
|---|---|
| Day | The day before |
| Week (daily figure) | Same weekday last week |
| Month (daily figure) | Same date last month |
| 7-day average | Average of the previous 7 days |
| Last 7 days | The 7 days before |
| Week to date | Same days last week, starting Monday |
| Month to date | Same number of days last month |
| Daily average | Full last month's daily average |

If an export is taken during the day (last order before 22:00), that day is compared with other days up to the same time.

## 5. Forecast rules

**Month forecast** = month to date + remaining days. Remaining days use each branch's average week-on-week growth over the last 2 weeks, compounded each week.

**Day forecast** = orders so far ÷ the share of daily orders normally reached by that time. Hourly shares come from the previous 14 days.

## 6. Weight and price rules

1. **Final weight** of an order = the larger of actual weight and length × width × height (cm) ÷ 6000. Without dimensions, use actual weight.
2. **Average weight** = total final weight ÷ orders. This is the only average-weight figure used.
3. List price is based on final weight and route, from the current price list, excluding VAT.
4. Discount rate = 1 − (freight − discount) ÷ list price.

## 7. Customer rules

1. A customer is identified by the sender's phone number.
2. **New-customer orders** = orders from customers on the official New Customer list for that same month. **Existing-customer orders** = total − new.
3. **Order retention** = orders in month n+1 from customers who ordered in month n ÷ all orders in month n. For an unfinished month, use the same days in both months.
4. **Customer alerts:** a customer is listed only if **both** conditions are met. The minimum of 10 orders also applies to customers who stopped.

| Alert | Drop is more than | And orders lost |
|---|---|---|
| Day | 50% | 10 or more |
| 3 days | 30% | 10 or more |
| Week | 20% | 10 or more |
| Month | 10% | 10 or more |

**Stopped** means no orders in the current period. **Down** means still sending, but less.

## 8. Agent and display rules

**Agent activity**

- Pickup: the agent is the sending outlet.
- Delivery: the agent is the receiving outlet and the order has been delivered.
- Total active: pickup **or** delivery; each agent is counted once.

**Estimated commission** (excluding CVT)

| Type | Rate |
|---|---|
| Pickup | 15% of revenue excluding VAT |
| Delivery at the counter | $0.25 per order |
| Home delivery (VAS code VTT) | $0.40 per order |

These are estimates for monitoring, not payment figures.

**Today tab**

1. It opens on today's date (Phnom Penh time).
2. Block order: overview cards, day forecast, daily and cumulative comparisons, daily trend, channels, agents, branches, post offices, customer alerts.
3. Use charts first, for phone reading. Tables are only for branches, post offices and agents.
4. Every block has Details, Save image and Save Excel.

## 9. Waiting for confirmation

| Topic | Current setting |
|---|---|
| MEC month forecast | Held at last week's level, no growth |
| Day forecast before any data arrives | Same weekday last week × 2-week growth |
| Customer alert: day | Compared with the day before |
| Customer alert: 3 days | Compared with the same 3 days last week |
| Customer alert: week | Last 7 days against the 7 days before |
| Customer alert: month | Month to date against the same period last month |
| Total number of agents | 910, from the target file and Agent Report |
| Customer phone numbers | Middle digits hidden, including in Excel |

## 10. Changing a rule

1. Mr Khải approves the change.
2. Update the code and this document together.
3. Rebuild and run the check.
4. Record the date and the change below.

| Date | Change |
|---|---|
| 22/12/2026 | First version |

# Folio glossary

## Monthly sheet language

**Monthly sheet**:
Named incoming and outgoing amounts assigned to one calendar month.

**Section**:
A heading organizing related items on a monthly sheet, with a subtotal calculated from those items.
_Avoid_: Group.

**Item**:
A named thing tracked with a monthly amount, such as salary, house savings, or a credit card bill.
_Avoid_: Record, transaction, account as a general name for every item.

**Monthly amount**:
The amount assigned to an item for a reporting month. For a credit card, this is the bill amount being accounted for that month, not the amount paid.

**Explanation**:
A named part of a money-out item's monthly amount, such as one charge on a card bill. A negative explanation is a credit, such as a refund, cashback or rebate. Explanations can add up to less than the monthly amount, but not more, and they never change totals.
_Avoid_: Netting a credit off a charge.

**Category**:
What an amount was for, such as groceries, travel or salary. An item or an explanation takes at most one. An explanation without its own category counts under its item's, as does whatever the explanations leave unexplained. Categories never change totals, and a section is still the item's place on the sheet.
_Avoid_: Tag, label, budget.

**Monthly remainder**:
The monthly sheet's entered incoming amounts minus its entered outgoing amounts, including savings and investment contributions. It is not a bank balance or a measure of consumption.

**Monthly recurring item**:
An item whose name appears in subsequent monthly sheets until the user stops it. Recurrence alone does not establish a monthly amount or confirm receipt or payment.
_Avoid_: Recurring transaction.

**Usual amount**:
An optional amount suggested for a recurring item. It contributes to a monthly sheet only when the user enters or applies it.

**Recent average**:
The average of an item's entered monthly amounts in the six months before a monthly sheet's month, when at least three of them have one. Blank months are left out. A monthly amount is compared with it; it is never a target and never fills an amount.
_Avoid_: Usual, normal, typical, budget, target.

**Recurring item change**:
A draft that changes whether an item repeats, its usual amount, or its section from a given month onward.

## Financial terms

| Term | Meaning |
| --- | --- |
| Reporting month | Calendar month to which an item contributes in the monthly plan; distinct from its actual payment date. |
| Monthly surplus | Recorded income minus recognized spending minus completed savings/investment allocations. Not a bank balance. |
| Projected surplus | Expected full-month income minus expected full-month spending and allocations, with actuals replacing matched estimates. |
| Liquid balance | Latest observed balance of accounts explicitly included in spendable cash, with observation timestamps. |
| Account | A bank, cash, credit card, investment, or savings account; may be tracked only at summary level. |
| Statement | A credit card billing cycle, its new spending and adjustments, total amount due, and due date. |
| Statement spending | New cycle charges plus fees/interest minus cycle refunds; excludes prior balances and payments. |
| Obligation | Amount still due for a bill. It affects cash planning, not a second expense. |
| Payment | Movement of cash settling an obligation; not additional spending when the statement has already been recognized. |
| Allocation | Completed transfer of funds from spendable cash to savings or investments; reduces monthly surplus but is not consumption. |
| Internal transfer | Movement between owned accounts; no income or spending. A transfer may have an allocation purpose. |
| Draft | Proposed record requiring validation and, initially, user confirmation before it affects totals. |
| Amendment | Draft that changes the amount or explanations of an item that already has a monthly amount. Refused on acceptance if that amount or those explanations changed after it was proposed. |
| Posting | Confirmed financial record that participates in deterministic summaries. |
| Evidence | Source metadata supporting a draft, such as an email message ID or a statement page reference. |
| Balance snapshot | User-entered or imported account balance at a stated time. Not reconstructed from incomplete transaction tracking. |
| Coverage | Which expected income, bills, and allocations have been confirmed for a month. |
| Reconciliation | Linking independent observations of the same financial event without counting it twice. |

| Term | Meaning |
| --- | --- |
| Funding boundary | User-designated main funding accounts; distinct from all owned or liquid accounts. |
| Monthly funding remainder | Confirmed inflows minus outflows crossing the funding boundary during the reporting month, excluding opening cash. |
| Personal spending envelope | Separate owned spending account funded by transfers; funding is not consumption. |
| Envelope return | Unused money transferred back from the spending account; not salary. |
| Claim | Expected reimbursement, which may be pending or partially received. |
| Recovery | Confirmed reimbursement attributed to a recognized cost, reducing net personal cost once. |
| Legacy monthly review balance | Original spreadsheet formula result retained for comparison, not posted as cash or spending. |

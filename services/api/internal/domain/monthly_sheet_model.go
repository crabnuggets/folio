package domain

import "fmt"

type MonthlySectionDefinition struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Direction   string `json:"direction"`
	AmountLabel string `json:"amount_label"`
}
type MonthlyPreference struct {
	Month            string `json:"month"`
	SectionID        string `json:"section_id"`
	RepeatMonthly    bool   `json:"repeat_monthly"`
	UsualAmountMinor *Money `json:"usual_amount_minor"`
}
type MonthlyItemIdentity struct {
	ID          string              `json:"id"`
	Name        string              `json:"name"`
	Direction   string              `json:"direction"`
	Aliases     []string            `json:"aliases"`
	Preferences []MonthlyPreference `json:"preferences"`
	// CategoryID applies in every month, to the whole amount or to whatever
	// part of it the explanations leave without a category of their own.
	CategoryID string `json:"category_id,omitempty"`
}

// MonthlyCategory says what money was for, across sections and months.
type MonthlyCategory struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type MonthlyStoredRow struct {
	ItemID       string               `json:"item_id"`
	SectionID    string               `json:"section_id"`
	AmountMinor  *Money               `json:"amount_minor"`
	Note         string               `json:"note"`
	Removed      bool                 `json:"removed"`
	Generated    bool                 `json:"generated"`
	Touched      bool                 `json:"touched"`
	Explanations []MonthlyExplanation `json:"explanations,omitempty"`
}

type MonthlyExplanation struct {
	Name        string `json:"name"`
	AmountMinor Money  `json:"amount_minor"`
	CategoryID  string `json:"category_id,omitempty"`
}
type MonthlySheetData struct {
	Sections   []MonthlySectionDefinition             `json:"sections"`
	Categories []MonthlyCategory                      `json:"categories"`
	Items      map[string]MonthlyItemIdentity         `json:"items"`
	Rows       map[string]map[string]MonthlyStoredRow `json:"rows"`
}
type MonthlyStoredUndo struct {
	Token   string           `json:"token"`
	Version int64            `json:"version"`
	Before  MonthlySheetData `json:"before"`
}
type MonthlySheetState struct {
	MonthlySheetData
	Version        int64              `json:"version"`
	CurrencyLocked bool               `json:"currency_locked"`
	Undo           *MonthlyStoredUndo `json:"undo"`
}
type MonthlyItemInput struct {
	SectionID        string  `json:"section_id"`
	Name             string  `json:"name"`
	AmountMinor      *Money  `json:"amount_minor"`
	Note             string  `json:"note"`
	RepeatMonthly    *bool   `json:"repeat_monthly,omitempty"`
	UsualAmountMinor *Money  `json:"usual_amount_minor"`
	ItemID           *string `json:"item_id"`
	// CategoryID sets the item's category. Omitted keeps an existing item's category.
	CategoryID *string `json:"category_id,omitempty"`
	// Explanations and NewCategories are set only when accepting a proposal; the add endpoint cannot send them.
	Explanations  []MonthlyExplanation `json:"-"`
	NewCategories []MonthlyCategory    `json:"-"`
}
type MonthlyItemUpdate struct {
	SectionID        string               `json:"section_id"`
	Name             string               `json:"name"`
	AmountMinor      *Money               `json:"amount_minor"`
	Note             string               `json:"note"`
	RepeatMonthly    bool                 `json:"repeat_monthly"`
	UsualAmountMinor *Money               `json:"usual_amount_minor"`
	Explanations     []MonthlyExplanation `json:"explanations,omitzero"`
	// CategoryID sets the item's category, or clears it when empty. Omitted keeps it.
	CategoryID *string `json:"category_id,omitempty"`
	// NewCategories is set only when accepting a proposal.
	NewCategories []MonthlyCategory `json:"-"`
}
type MonthlyCategoryInput struct {
	Name string `json:"name"`
}
type MonthlyUsualInput struct {
	SectionID *string `json:"section_id"`
}
type MonthlyUndoInput struct {
	UndoToken string `json:"undo_token"`
}
type MonthlySectionInput struct {
	Name      string `json:"name"`
	Direction string `json:"direction"`
}
type MonthlySectionRename struct {
	Name string `json:"name"`
}
type MonthlyItem struct {
	ID               string               `json:"id"`
	Name             string               `json:"name"`
	SectionID        string               `json:"section_id"`
	AmountMinor      *Money               `json:"amount_minor"`
	Note             string               `json:"note"`
	RepeatMonthly    bool                 `json:"repeat_monthly"`
	UsualAmountMinor *Money               `json:"usual_amount_minor"`
	RecurrenceSince  *string              `json:"recurrence_since"`
	CategoryID       *string              `json:"category_id"`
	Explanations     []MonthlyExplanation `json:"explanations,omitempty"`
	UnexplainedMinor *Money               `json:"unexplained_minor,omitempty"`
	Comparison       *MonthlyComparison   `json:"comparison,omitempty"`
}

// MonthlyComparison is present on an item whose monthly amount differs from its
// recent average by enough to point out. Nothing is stored; it is worked out on
// each read from the months before the selected one.
type MonthlyComparison struct {
	// AverageMinor is the recent average: the item's entered amounts in Months, averaged.
	AverageMinor Money    `json:"average_minor"`
	Months       []string `json:"months"`
	// DifferenceMinor is the monthly amount minus the recent average.
	DifferenceMinor Money `json:"difference_minor"`
	// Percent is the size of the difference against the recent average, or nil when that is zero.
	Percent *int `json:"percent"`
	// CategoryID is the category behind at least half of the difference, when one is.
	CategoryID *string `json:"category_id"`
}
type MonthlySection struct {
	MonthlySectionDefinition
	TotalMinor   Money         `json:"total_minor"`
	MissingCount int           `json:"missing_count"`
	Items        []MonthlyItem `json:"items"`
}
type MonthlySheet struct {
	Month            string            `json:"month"`
	Version          int64             `json:"version"`
	Currency         string            `json:"currency"`
	CurrencyExponent int               `json:"currency_exponent"`
	CurrencyLocked   bool              `json:"currency_locked"`
	UndoToken        *string           `json:"undo_token"`
	MoneyInMinor     Money             `json:"money_in_minor"`
	MoneyOutMinor    Money             `json:"money_out_minor"`
	RemainderMinor   Money             `json:"remainder_minor"`
	MissingCount     int               `json:"missing_count"`
	Sections         []MonthlySection  `json:"sections"`
	Categories       []MonthlyCategory `json:"categories"`
}
type MonthlyItemSuggestion struct {
	ID                 string  `json:"id"`
	Name               string  `json:"name"`
	SectionID          string  `json:"section_id"`
	SectionName        string  `json:"section_name"`
	Direction          string  `json:"direction"`
	RepeatMonthly      bool    `json:"repeat_monthly"`
	UsualAmountMinor   *Money  `json:"usual_amount_minor"`
	CurrentMonthItemID *string `json:"current_month_item_id"`
}
type MonthlyItemSuggestions struct {
	Items []MonthlyItemSuggestion `json:"items"`
}

func newMonthlySheetState() MonthlySheetState {
	return MonthlySheetState{Version: 1, MonthlySheetData: MonthlySheetData{
		Sections: []MonthlySectionDefinition{
			{"00000000-0000-4000-8000-000000000001", "Income", "in", "Amount"},
			{"00000000-0000-4000-8000-000000000002", "Other money in", "in", "Amount"},
			{"00000000-0000-4000-8000-000000000003", "Recurring expenses", "out", "Amount"},
			{"00000000-0000-4000-8000-000000000004", "Credit cards", "out", "Bill amount"},
			{"00000000-0000-4000-8000-000000000005", "Other money out", "out", "Amount"},
		}, Categories: defaultMonthlyCategories(), Items: map[string]MonthlyItemIdentity{}, Rows: map[string]map[string]MonthlyStoredRow{},
	}}
}

// defaultMonthlyCategories is the list an owner starts with. An owner document
// saved before categories existed has no list of its own, so it starts here too.
func defaultMonthlyCategories() []MonthlyCategory {
	names := []string{"Cashback and rebates", "Claims and refunds", "Entertainment", "Family", "Fees", "Food and drink", "Groceries", "Health", "Insurance", "Interest", "Personal spending", "Salary", "Savings and investments", "Shopping", "Subscriptions", "Tax", "Transport", "Travel"}
	categories := make([]MonthlyCategory, len(names))
	for i, name := range names {
		categories[i] = MonthlyCategory{fmt.Sprintf("00000000-0000-4000-8000-0000000001%02d", i+1), name}
	}
	return categories
}

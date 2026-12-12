package domain

import (
	"sort"
	"time"
)

// MaxMonthlyRange is the most months one read across months returns.
const MaxMonthlyRange = 24

type MonthlySummaryInput struct {
	From string
	To   string
	// Category, a category name, narrows the result to what counts under it.
	Category string
	// ItemID narrows items and parts to one item.
	ItemID string
	Parts  bool
	// BySection adds each section's subtotals, and lists an item once for each
	// section it sat in, with the amounts of the months it was there.
	BySection bool
}
type MonthlySummaryMonth struct {
	Month string `json:"month"`
	// Opened is false when the month holds nothing yet and shows only items that recur into it.
	Opened         bool  `json:"opened"`
	MoneyInMinor   Money `json:"money_in_minor"`
	MoneyOutMinor  Money `json:"money_out_minor"`
	RemainderMinor Money `json:"remainder_minor"`
	MissingCount   int   `json:"missing_count"`
	PendingDrafts  int   `json:"pending_drafts"`
}
type MonthlySummaryTotal struct {
	MoneyInMinor   Money `json:"money_in_minor"`
	MoneyOutMinor  Money `json:"money_out_minor"`
	RemainderMinor Money `json:"remainder_minor"`
	MissingCount   int   `json:"missing_count"`
}

// MonthlySummaryItem is one item across the range. Amounts has a key for each
// month the item is on the sheet: null when blank, an amount when entered.
type MonthlySummaryItem struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Direction   string            `json:"direction"`
	SectionID   string            `json:"section_id"`
	CategoryID  *string           `json:"category_id"`
	Amounts     map[string]*Money `json:"amounts"`
	TotalMinor  Money             `json:"total_minor"`
	BlankMonths int               `json:"blank_months"`
}

// MonthlySummarySection is one section's subtotal in each month of the range.
type MonthlySummarySection struct {
	SectionID  string           `json:"section_id"`
	Amounts    map[string]Money `json:"amounts"`
	TotalMinor Money            `json:"total_minor"`
}
type MonthlySummaryCategory struct {
	Direction  string           `json:"direction"`
	CategoryID *string          `json:"category_id"`
	Name       string           `json:"name"`
	Amounts    map[string]Money `json:"amounts"`
	TotalMinor Money            `json:"total_minor"`
}

// MonthlySummaryPart is one amount counted under a category: an item without
// explanations, an explanation, or what an item's explanations leave unexplained.
type MonthlySummaryPart struct {
	Month       string  `json:"month"`
	ItemID      string  `json:"item_id"`
	Kind        string  `json:"kind"`
	Name        string  `json:"name"`
	AmountMinor Money   `json:"amount_minor"`
	CategoryID  *string `json:"category_id"`
}
type MonthlySummary struct {
	From             string                     `json:"from"`
	To               string                     `json:"to"`
	Version          int64                      `json:"version"`
	Currency         string                     `json:"currency"`
	CurrencyExponent int                        `json:"currency_exponent"`
	Sections         []MonthlySectionDefinition `json:"sections"`
	Categories       []MonthlyCategory          `json:"categories"`
	Months           []MonthlySummaryMonth      `json:"months"`
	Total            MonthlySummaryTotal        `json:"total"`
	Items            []MonthlySummaryItem       `json:"items"`
	ByCategory       []MonthlySummaryCategory   `json:"by_category"`
	BySection        []MonthlySummarySection    `json:"by_section,omitempty"`
	Parts            []MonthlySummaryPart       `json:"parts,omitempty"`
}

// MonthlySheetRange returns the monthly sheet of every month from one month to
// another, inclusive, each as PreviewMonthlySheet shows it. Nothing is stored.
func (s *State) MonthlySheetRange(from, to string) ([]MonthlySheet, error) {
	if !ValidMonth(from) || !ValidMonth(to) {
		return nil, Invalid("Invalid monthly sheet month")
	}
	if from > to {
		return nil, Invalid("The first month must not be after the last month")
	}
	sheets := []MonthlySheet{}
	for at, _ := time.Parse("2006-01", from); at.Format("2006-01") <= to; at = at.AddDate(0, 1, 0) {
		if len(sheets) == MaxMonthlyRange {
			return nil, Invalid("Read at most 24 months at a time")
		}
		sheet, err := s.PreviewMonthlySheet(at.Format("2006-01"))
		if err != nil {
			return nil, err
		}
		sheets = append(sheets, sheet)
	}
	return sheets, nil
}

// monthlyCategoryParts counts every entered amount on a sheet once. An explanation
// counts under its own category, or its item's when it has none. An item without
// explanations, and whatever its explanations leave unexplained, counts under the
// item's category. A category the owner no longer has counts as none.
func (s *State) monthlyCategoryParts(item MonthlyItem, month string) []MonthlySummaryPart {
	if item.AmountMinor == nil {
		return nil
	}
	category := func(ids ...string) *string {
		for _, id := range ids {
			if id != "" {
				if !s.monthlyCategoryExists(id) {
					return nil
				}
				return &id
			}
		}
		return nil
	}
	own := ""
	if item.CategoryID != nil {
		own = *item.CategoryID
	}
	if len(item.Explanations) == 0 {
		return []MonthlySummaryPart{{month, item.ID, "item", item.Name, *item.AmountMinor, category(own)}}
	}
	parts := []MonthlySummaryPart{}
	for _, explanation := range item.Explanations {
		parts = append(parts, MonthlySummaryPart{month, item.ID, "explanation", explanation.Name, explanation.AmountMinor, category(explanation.CategoryID, own)})
	}
	if item.UnexplainedMinor != nil {
		parts = append(parts, MonthlySummaryPart{month, item.ID, "unexplained", item.Name, *item.UnexplainedMinor, category(own)})
	}
	return parts
}

// SummarizeMonthlySheets reads a range of months in a compact form: each item
// once with its monthly amounts, totals by category, and the totals of each month.
func (s *State) SummarizeMonthlySheets(in MonthlySummaryInput) (MonthlySummary, error) {
	sheets, err := s.MonthlySheetRange(in.From, in.To)
	if err != nil {
		return MonthlySummary{}, err
	}
	if in.ItemID != "" && !ValidID(in.ItemID) {
		return MonthlySummary{}, Invalid("item_id must be an item id")
	}
	var only *MonthlyCategory
	if monthlyName(in.Category) != "" {
		category, ok := s.monthlyCategoryNamed(in.Category)
		if !ok {
			return MonthlySummary{}, Invalid("Choose a category from your list")
		}
		only = &category
	}
	names := map[string]string{}
	for _, category := range s.MonthlySheet.Categories {
		names[category.ID] = category.Name
	}
	pending := map[string]int{}
	for _, draft := range s.MonthlyDrafts {
		if draft.State == "pending" {
			pending[draft.Month]++
		}
	}
	result := MonthlySummary{From: in.From, To: in.To, Version: s.MonthlySheet.Version, Currency: s.Settings.Currency, CurrencyExponent: s.Settings.CurrencyExponent, Sections: s.MonthlySheet.Sections, Categories: s.sortedMonthlyCategories(), Months: []MonthlySummaryMonth{}, Items: []MonthlySummaryItem{}, ByCategory: []MonthlySummaryCategory{}}
	type itemSum struct {
		MonthlySummaryItem
		total   summarySum
		counted bool
	}
	type categorySum struct {
		MonthlySummaryCategory
		total summarySum
		month map[string]*summarySum
	}
	items := map[string]*itemSum{}
	categories := map[string]*categorySum{}
	sections := map[string]*summarySum{}
	if in.BySection {
		for _, section := range s.MonthlySheet.Sections {
			sections[section.ID] = &summarySum{}
			result.BySection = append(result.BySection, MonthlySummarySection{SectionID: section.ID, Amounts: map[string]Money{}})
		}
	}
	var incoming, outgoing summarySum
	for _, sheet := range sheets {
		_, opened := s.MonthlySheet.Rows[sheet.Month]
		result.Months = append(result.Months, MonthlySummaryMonth{sheet.Month, opened, sheet.MoneyInMinor, sheet.MoneyOutMinor, sheet.RemainderMinor, sheet.MissingCount, pending[sheet.Month]})
		incoming.add(sheet.MoneyInMinor)
		outgoing.add(sheet.MoneyOutMinor)
		result.Total.MissingCount += sheet.MissingCount
		for at, section := range sheet.Sections {
			if in.BySection {
				result.BySection[at].Amounts[sheet.Month] = section.TotalMinor
				sections[section.ID].add(section.TotalMinor)
			}
			for _, item := range section.Items {
				if in.ItemID != "" && item.ID != in.ItemID {
					continue
				}
				key := item.ID
				if in.BySection {
					key += section.ID
				}
				line := items[key]
				if line == nil {
					line = &itemSum{MonthlySummaryItem: MonthlySummaryItem{ID: item.ID, Name: item.Name, Direction: section.Direction, CategoryID: item.CategoryID, Amounts: map[string]*Money{}}}
					items[key] = line
				}
				// Without rows by section, the item's section is the one it has in its latest month of the range.
				line.SectionID = item.SectionID
				line.Amounts[sheet.Month] = item.AmountMinor
				if item.AmountMinor == nil {
					line.BlankMonths++
				} else {
					line.total.add(*item.AmountMinor)
				}
				// A blank item in the category stays visible; an entered one needs a part counted under it.
				line.counted = line.counted || only == nil || item.AmountMinor == nil && item.CategoryID != nil && *item.CategoryID == only.ID
				for _, part := range s.monthlyCategoryParts(item, sheet.Month) {
					id := ""
					if part.CategoryID != nil {
						id = *part.CategoryID
					}
					if only != nil && id != only.ID {
						continue
					}
					line.counted = true
					if in.Parts {
						result.Parts = append(result.Parts, part)
					}
					key := section.Direction + id
					sum := categories[key]
					if sum == nil {
						name := "No category"
						if id != "" {
							name = names[id]
						}
						sum = &categorySum{MonthlySummaryCategory: MonthlySummaryCategory{Direction: section.Direction, CategoryID: part.CategoryID, Name: name, Amounts: map[string]Money{}}, month: map[string]*summarySum{}}
						categories[key] = sum
					}
					if sum.month[sheet.Month] == nil {
						sum.month[sheet.Month] = &summarySum{}
					}
					sum.month[sheet.Month].add(part.AmountMinor)
					sum.total.add(part.AmountMinor)
				}
			}
		}
	}
	if result.Total.MoneyInMinor, err = incoming.value(); err != nil {
		return MonthlySummary{}, err
	}
	if result.Total.MoneyOutMinor, err = outgoing.value(); err != nil {
		return MonthlySummary{}, err
	}
	if result.Total.RemainderMinor, err = summarySubtract(result.Total.MoneyInMinor, result.Total.MoneyOutMinor); err != nil {
		return MonthlySummary{}, err
	}
	for _, line := range items {
		if !line.counted {
			continue
		}
		if line.TotalMinor, err = line.total.value(); err != nil {
			return MonthlySummary{}, err
		}
		result.Items = append(result.Items, line.MonthlySummaryItem)
	}
	sort.Slice(result.Items, func(i, j int) bool {
		a, b := result.Items[i], result.Items[j]
		if a.Direction != b.Direction {
			return a.Direction < b.Direction
		}
		if monthlyNameKey(a.Name) != monthlyNameKey(b.Name) {
			return monthlyNameKey(a.Name) < monthlyNameKey(b.Name)
		}
		if a.ID != b.ID {
			return a.ID < b.ID
		}
		return a.SectionID < b.SectionID
	})
	for at := range result.BySection {
		if result.BySection[at].TotalMinor, err = sections[result.BySection[at].SectionID].value(); err != nil {
			return MonthlySummary{}, err
		}
	}
	for _, sum := range categories {
		if sum.TotalMinor, err = sum.total.value(); err != nil {
			return MonthlySummary{}, err
		}
		for month, amount := range sum.month {
			if sum.Amounts[month], err = amount.value(); err != nil {
				return MonthlySummary{}, err
			}
		}
		result.ByCategory = append(result.ByCategory, sum.MonthlySummaryCategory)
	}
	// Largest first within money in and money out, so credits such as cashback come last.
	sort.Slice(result.ByCategory, func(i, j int) bool {
		a, b := result.ByCategory[i], result.ByCategory[j]
		if a.Direction != b.Direction {
			return a.Direction < b.Direction
		}
		if a.TotalMinor != b.TotalMinor {
			return a.TotalMinor > b.TotalMinor
		}
		return monthlyNameKey(a.Name) < monthlyNameKey(b.Name)
	})
	return result, nil
}

package domain

import "sort"

func (s *State) monthlyCategoryExists(id string) bool {
	for _, category := range s.MonthlySheet.Categories {
		if category.ID == id {
			return true
		}
	}
	return false
}

func (s *State) monthlyCategoryNamed(name string) (MonthlyCategory, bool) {
	for _, category := range s.MonthlySheet.Categories {
		if monthlyNameKey(category.Name) == monthlyNameKey(name) {
			return category, true
		}
	}
	return MonthlyCategory{}, false
}

func monthlyCategoryName(name string) (string, error) {
	name = monthlyName(name)
	if name == "" || len(name) > 60 {
		return "", Invalid("Category name must contain 1 to 60 bytes")
	}
	return name, nil
}

// checkMonthlyCategories refuses a category the owner does not have, so a stale
// client cannot bring back one that was removed.
func (s *State) checkMonthlyCategories(item *string, explanations []MonthlyExplanation) error {
	if item != nil && *item != "" && !s.monthlyCategoryExists(*item) {
		return Invalid("Choose a category from your list")
	}
	for _, explanation := range explanations {
		if explanation.CategoryID != "" && !s.monthlyCategoryExists(explanation.CategoryID) {
			return Invalid("Choose a category from your list")
		}
	}
	return nil
}

// adoptMonthlyCategories adds the categories an accepted proposal suggested.
func (s *State) adoptMonthlyCategories(categories []MonthlyCategory) error {
	for _, category := range categories {
		if s.monthlyCategoryExists(category.ID) {
			continue
		}
		if len(s.MonthlySheet.Categories) >= 100 {
			return Invalid("You can have at most 100 categories. Remove one first")
		}
		s.MonthlySheet.Categories = append(s.MonthlySheet.Categories, category)
	}
	return nil
}

func (s *State) sortedMonthlyCategories() []MonthlyCategory {
	categories := append([]MonthlyCategory{}, s.MonthlySheet.Categories...)
	sort.Slice(categories, func(i, j int) bool {
		a, b := monthlyNameKey(categories[i].Name), monthlyNameKey(categories[j].Name)
		if a == b {
			return categories[i].ID < categories[j].ID
		}
		return a < b
	})
	return categories
}

// rememberedMonthlyCategories maps an explanation name to the category it had
// most recently, so a charge that returns keeps the owner's choice.
func (s *State) rememberedMonthlyCategories() map[string]string {
	remembered := map[string]string{}
	for _, month := range sortedKeys(s.MonthlySheet.Rows) {
		rows := s.MonthlySheet.Rows[month]
		for _, id := range sortedKeys(rows) {
			if rows[id].Removed {
				continue
			}
			for _, explanation := range rows[id].Explanations {
				if explanation.CategoryID != "" {
					remembered[monthlyNameKey(explanation.Name)] = explanation.CategoryID
				}
			}
		}
	}
	return remembered
}

func (s *State) CreateMonthlyCategory(month string, in MonthlyCategoryInput, expected int64) (MonthlySheet, error) {
	before, err := s.monthlyBefore(month, expected)
	if err != nil {
		return MonthlySheet{}, err
	}
	name, err := monthlyCategoryName(in.Name)
	if err != nil {
		return MonthlySheet{}, err
	}
	if _, exists := s.monthlyCategoryNamed(name); exists {
		return MonthlySheet{}, Fail(409, "CATEGORY_NAME_EXISTS", "A category with this name already exists")
	}
	if err := s.adoptMonthlyCategories([]MonthlyCategory{{NewID(), name}}); err != nil {
		return MonthlySheet{}, err
	}
	return s.monthlyFinish(month, before, true)
}

func (s *State) RenameMonthlyCategory(month, id string, in MonthlyCategoryInput, expected int64) (MonthlySheet, error) {
	before, err := s.monthlyBefore(month, expected)
	if err != nil {
		return MonthlySheet{}, err
	}
	if !s.monthlyCategoryExists(id) {
		return MonthlySheet{}, NotFound()
	}
	name, err := monthlyCategoryName(in.Name)
	if err != nil {
		return MonthlySheet{}, err
	}
	if other, exists := s.monthlyCategoryNamed(name); exists && other.ID != id {
		return MonthlySheet{}, Fail(409, "CATEGORY_NAME_EXISTS", "A category with this name already exists")
	}
	for i := range s.MonthlySheet.Categories {
		if s.MonthlySheet.Categories[i].ID == id {
			s.MonthlySheet.Categories[i].Name = name
		}
	}
	return s.monthlyFinish(month, before, true)
}

// RemoveMonthlyCategory leaves every item and explanation that used the category
// with none. Amounts and totals stay as they are.
func (s *State) RemoveMonthlyCategory(month, id string, expected int64) (MonthlySheet, error) {
	before, err := s.monthlyBefore(month, expected)
	if err != nil {
		return MonthlySheet{}, err
	}
	if !s.monthlyCategoryExists(id) {
		return MonthlySheet{}, NotFound()
	}
	kept := []MonthlyCategory{}
	for _, category := range s.MonthlySheet.Categories {
		if category.ID != id {
			kept = append(kept, category)
		}
	}
	s.MonthlySheet.Categories = kept
	for itemID, item := range s.MonthlySheet.Items {
		if item.CategoryID == id {
			item.CategoryID = ""
			s.MonthlySheet.Items[itemID] = item
		}
	}
	for _, rows := range s.MonthlySheet.Rows {
		for _, row := range rows {
			for i := range row.Explanations {
				if row.Explanations[i].CategoryID == id {
					row.Explanations[i].CategoryID = ""
				}
			}
		}
	}
	return s.monthlyFinish(month, before, true)
}

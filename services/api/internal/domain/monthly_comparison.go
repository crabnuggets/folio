package domain

import (
	"math/big"
	"time"
)

const (
	// The recent average covers the six months before the selected month and
	// needs an entered amount in at least three of them.
	recentAverageMonths    = 6
	recentAverageMinMonths = 3
	// A difference is pointed out only when it is at least this share of the
	// recent average and at least this many whole currency units.
	comparisonMinPercent = 25
	comparisonMinUnits   = 50
)

// monthlyComparison compares a row's amount with the item's recent average. It
// returns nil when there is too little history or the difference is small.
// Blank and removed months are left out of the average; an entered zero counts.
func (s *State) monthlyComparison(month, id string, row MonthlyStoredRow) *MonthlyComparison {
	start, err := time.Parse("2006-01", month)
	if row.AmountMinor == nil || err != nil {
		return nil
	}
	months, earlier, sum := []string{}, []MonthlyStoredRow{}, new(big.Int)
	for back := recentAverageMonths; back >= 1; back-- {
		m := start.AddDate(0, -back, 0).Format("2006-01")
		past, ok := s.MonthlySheet.Rows[m][id]
		if !ok || past.Removed || past.AmountMinor == nil {
			continue
		}
		months, earlier = append(months, m), append(earlier, past)
		sum.Add(sum, big.NewInt(int64(*past.AmountMinor)))
	}
	if len(months) < recentAverageMinMonths {
		return nil
	}
	// The difference stays multiplied by the number of months, so both tests are exact.
	n := big.NewInt(int64(len(months)))
	difference := new(big.Int).Mul(big.NewInt(int64(*row.AmountMinor)), n)
	difference.Sub(difference, sum)
	size := new(big.Int).Abs(difference)
	floor := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(s.Settings.CurrencyExponent)), nil)
	floor.Mul(floor, big.NewInt(comparisonMinUnits)).Mul(floor, n)
	share := new(big.Int).Mul(size, big.NewInt(100))
	if size.Cmp(floor) < 0 || share.Cmp(new(big.Int).Mul(sum, big.NewInt(comparisonMinPercent))) < 0 {
		return nil
	}
	average := Money(roundedQuotient(sum, n).Int64())
	result := &MonthlyComparison{AverageMinor: average, Months: months, DifferenceMinor: *row.AmountMinor - average}
	if sum.Sign() > 0 {
		if percent := roundedQuotient(share, sum); percent.IsInt64() {
			value := int(percent.Int64())
			result.Percent = &value
		}
	}
	if category := monthlyDifferenceCategory(s.MonthlySheet.Items[id], row, earlier, difference, n); category != "" {
		result.CategoryID = &category
	}
	return result
}

// roundedQuotient divides a nonnegative total by a positive count, rounding half up.
func roundedQuotient(total, count *big.Int) *big.Int {
	doubled := new(big.Int).Lsh(total, 1)
	doubled.Add(doubled, count)
	return doubled.Quo(doubled, new(big.Int).Lsh(count, 1))
}

// monthlyCategoryParts counts a row's amount once by category, as the category
// summary does: an explanation under its own category or else its item's, and
// the item's for the rest. The empty key is no category. The second result
// says whether explanations with their own category cover at least half of the
// amount, which is when the split says where the money went.
func monthlyCategoryParts(item MonthlyItemIdentity, row MonthlyStoredRow) (map[string]*big.Int, bool) {
	parts := map[string]*big.Int{}
	add := func(category string, amount *big.Int) {
		if parts[category] == nil {
			parts[category] = new(big.Int)
		}
		parts[category].Add(parts[category], amount)
	}
	rest, own := big.NewInt(int64(*row.AmountMinor)), new(big.Int)
	for _, explanation := range row.Explanations {
		amount := big.NewInt(int64(explanation.AmountMinor))
		rest.Sub(rest, amount)
		if explanation.CategoryID == "" {
			add(item.CategoryID, amount)
			continue
		}
		add(explanation.CategoryID, amount)
		own.Add(own, amount)
	}
	add(item.CategoryID, rest)
	return parts, own.Lsh(own, 1).Cmp(big.NewInt(int64(*row.AmountMinor))) >= 0
}

// monthlyDifferenceCategory names the category behind most of an item's
// difference from its recent average, or returns "" when no category covers at
// least half of it. Months whose amounts are mostly not categorised by their
// explanations are left out, and at least three earlier months must remain;
// otherwise a category would look new only because older months were never
// explained. difference is the item's difference multiplied by months.
func monthlyDifferenceCategory(item MonthlyItemIdentity, row MonthlyStoredRow, earlier []MonthlyStoredRow, difference, months *big.Int) string {
	current, explained := monthlyCategoryParts(item, row)
	if !explained {
		return ""
	}
	sums, used := map[string]*big.Int{}, int64(0)
	for _, past := range earlier {
		parts, explained := monthlyCategoryParts(item, past)
		if !explained {
			continue
		}
		used++
		for category, amount := range parts {
			if sums[category] == nil {
				sums[category] = new(big.Int)
			}
			sums[category].Add(sums[category], amount)
		}
	}
	if used < recentAverageMinMonths {
		return ""
	}
	for category := range current {
		if sums[category] == nil {
			sums[category] = new(big.Int)
		}
	}
	// A category qualifies when its own difference, per month, is at least half
	// of the item's and points the same way.
	needed := new(big.Int).Abs(difference)
	needed.Mul(needed, big.NewInt(used))
	best, bestSize := "", new(big.Int)
	for _, category := range sortedKeys(sums) {
		if category == "" {
			continue
		}
		change := new(big.Int)
		if current[category] != nil {
			change.Mul(current[category], big.NewInt(used))
		}
		change.Sub(change, sums[category])
		size := new(big.Int).Abs(change)
		if change.Sign() != difference.Sign() || new(big.Int).Mul(size, new(big.Int).Lsh(months, 1)).Cmp(needed) < 0 {
			continue
		}
		if size.Cmp(bestSize) > 0 {
			best, bestSize = category, size
		}
	}
	return best
}

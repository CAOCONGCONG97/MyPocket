import { describe, expect, it } from 'vitest'
import { calculateMortgage, normalizeMortgageInput } from '../src/shared/mortgage'

describe('mortgage calculator', () => {
  it('computes equal payment monthly installment', () => {
    const input = normalizeMortgageInput({
      principal: 1_000_000,
      years: 30,
      annualRatePercent: 3.1,
      method: 'equal_payment'
    })
    expect(input).not.toBeNull()
    const result = calculateMortgage(input!)
    expect(result.months).toBe(360)
    expect(result.firstPayment).toBeGreaterThan(4000)
    expect(result.firstPayment).toBeLessThan(5000)
    expect(result.totalInterest).toBeGreaterThan(0)
    expect(result.schedulePreview.length).toBeGreaterThan(0)
  })

  it('computes equal principal with declining payments', () => {
    const result = calculateMortgage({
      principal: 600_000,
      years: 20,
      annualRatePercent: 3.0,
      method: 'equal_principal'
    })
    expect(result.firstPayment).toBeGreaterThan(result.lastPayment)
    expect(result.totalPayment).toBeGreaterThan(600_000)
  })
})

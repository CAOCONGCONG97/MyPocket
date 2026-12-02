/** 本地房贷计算：等额本息 / 等额本金。 */

export type MortgageMethod = 'equal_payment' | 'equal_principal'

export type MortgageInput = {
  principal: number
  years: number
  annualRatePercent: number
  method: MortgageMethod
}

export type MortgageMonth = {
  month: number
  payment: number
  principal: number
  interest: number
  balance: number
}

export type MortgageResult = {
  months: number
  monthlyRate: number
  firstPayment: number
  lastPayment: number
  totalPayment: number
  totalInterest: number
  schedulePreview: MortgageMonth[]
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function normalizeMortgageInput(raw: Partial<MortgageInput>): MortgageInput | null {
  const principal = Number(raw.principal)
  const years = Number(raw.years)
  const annualRatePercent = Number(raw.annualRatePercent)
  const method = raw.method === 'equal_principal' ? 'equal_principal' : 'equal_payment'
  if (!Number.isFinite(principal) || principal <= 0) return null
  if (!Number.isFinite(years) || years <= 0 || years > 50) return null
  if (!Number.isFinite(annualRatePercent) || annualRatePercent < 0 || annualRatePercent > 30) {
    return null
  }
  return { principal, years, annualRatePercent, method }
}

export function calculateMortgage(input: MortgageInput): MortgageResult {
  const months = Math.round(input.years * 12)
  const monthlyRate = input.annualRatePercent / 100 / 12
  const schedule: MortgageMonth[] = []
  let balance = input.principal
  let totalPayment = 0
  let totalInterest = 0

  if (input.method === 'equal_payment') {
    const payment =
      monthlyRate === 0
        ? input.principal / months
        : (input.principal * monthlyRate * Math.pow(1 + monthlyRate, months)) /
          (Math.pow(1 + monthlyRate, months) - 1)
    for (let month = 1; month <= months; month += 1) {
      const interest = balance * monthlyRate
      const principalPart = Math.min(payment - interest, balance)
      const actualPayment = principalPart + interest
      balance = Math.max(0, balance - principalPart)
      totalPayment += actualPayment
      totalInterest += interest
      schedule.push({
        month,
        payment: round2(actualPayment),
        principal: round2(principalPart),
        interest: round2(interest),
        balance: round2(balance)
      })
    }
  } else {
    const principalPart = input.principal / months
    for (let month = 1; month <= months; month += 1) {
      const interest = balance * monthlyRate
      const actualPrincipal = Math.min(principalPart, balance)
      const payment = actualPrincipal + interest
      balance = Math.max(0, balance - actualPrincipal)
      totalPayment += payment
      totalInterest += interest
      schedule.push({
        month,
        payment: round2(payment),
        principal: round2(actualPrincipal),
        interest: round2(interest),
        balance: round2(balance)
      })
    }
  }

  const preview =
    schedule.length <= 8
      ? schedule
      : [...schedule.slice(0, 4), ...schedule.slice(-4)]

  return {
    months,
    monthlyRate,
    firstPayment: schedule[0]?.payment ?? 0,
    lastPayment: schedule[schedule.length - 1]?.payment ?? 0,
    totalPayment: round2(totalPayment),
    totalInterest: round2(totalInterest),
    schedulePreview: preview
  }
}

export function formatYuan(n: number): string {
  return `${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 元`
}

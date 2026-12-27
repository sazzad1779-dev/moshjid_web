import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx'
import { buildReportModel } from './reportModel.jsx'

const COLORS = {
  ink: '1F2937',
  muted: '4B5563',
  subtle: '6B7280',
  income: '15803D',
  expense: 'C2410C',
  border: 'D1D5DB',
  lightBorder: 'E5E7EB',
  headerFill: 'F3F4F6',
  summaryFill: 'F3F4F6',
}

const tableBorders = {
  top: { style: BorderStyle.SINGLE, size: 2, color: COLORS.lightBorder },
  bottom: { style: BorderStyle.SINGLE, size: 2, color: COLORS.lightBorder },
  left: { style: BorderStyle.SINGLE, size: 2, color: COLORS.lightBorder },
  right: { style: BorderStyle.SINGLE, size: 2, color: COLORS.lightBorder },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: COLORS.lightBorder },
  insideVertical: { style: BorderStyle.SINGLE, size: 2, color: COLORS.lightBorder },
}

const noBorders = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
}

export function reportDocxFileName(filters = {}) {
  const range = filters.from || filters.to
    ? `${filters.from || 'beginning'}-to-${filters.to || 'today'}`
    : 'all-time'
  return `mosque-financial-report-${range}.docx`
}

function runsFromNode(node, options = {}) {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') {
    return [new TextRun({
      text: String(node),
      font: options.font,
      size: options.size || 18,
      color: options.color || COLORS.ink,
      bold: Boolean(options.bold),
      italics: Boolean(options.italics),
    })]
  }
  if (Array.isArray(node)) return node.flatMap(child => runsFromNode(child, options))
  if (typeof node === 'object' && node.props) {
    const bold = options.bold || node.type === 'b' || node.type === 'strong'
    return runsFromNode(node.props.children, { ...options, bold })
  }
  return []
}

function textParagraph(text, { size = 18, bold = false, color = COLORS.ink, alignment, spacing = { after: 80 }, font, italics = false } = {}) {
  return new Paragraph({
    alignment,
    spacing,
    children: [new TextRun({ text: String(text), font, size, bold, color, italics })],
  })
}

function heading(text, font) {
  return new Paragraph({
    spacing: { before: 160, after: 60 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border, space: 2 } },
    children: [new TextRun({ text, font, size: 22, bold: true, color: COLORS.ink })],
  })
}

function cell(content, { width, alignment = AlignmentType.LEFT, bold = false, fill, color = COLORS.ink, size = 16, font } = {}) {
  const items = (Array.isArray(content) ? content : [content]).map(item => {
    if (item instanceof Paragraph) return item
    return new Paragraph({
      alignment,
      spacing: { after: 0 },
      children: [new TextRun({ text: String(item ?? ''), font, size, bold, color })],
    })
  })
  return new TableCell({
    width: width ? { size: width, type: WidthType.PERCENTAGE } : undefined,
    shading: fill ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
    children: items.length ? items : [new Paragraph({ spacing: { after: 0 }, children: [] })],
  })
}

function makeTable({ headers, rows, footer, widths, aligns = [], font, size = 16 }) {
  const tableRows = []
  const alignAt = index => aligns[index] === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT
  const cellsFor = (values, options = {}) => values.map((value, index) => cell(value, {
    width: widths?.[index],
    alignment: alignAt(index),
    font,
    size,
    ...options,
  }))
  if (headers) {
    tableRows.push(new TableRow({
      tableHeader: true,
      children: cellsFor(headers, { bold: true, fill: COLORS.headerFill }),
    }))
  }
  for (const row of rows) tableRows.push(new TableRow({ children: cellsFor(row) }))
  if (footer) {
    tableRows.push(new TableRow({
      children: cellsFor(footer, { bold: true, fill: 'FFFFFF' }),
    }))
  }
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tableBorders,
    rows: tableRows,
  })
}

function createReportDocument({ data, filters, lang }) {
  const m = buildReportModel(data, filters, lang)
  const { t } = m
  const font = lang === 'bn' ? 'Nirmala UI' : 'Arial'
  const children = []

  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 0 },
    children: [new TextRun({ text: t.mosque, font, size: 32, bold: true, color: COLORS.ink })],
  }))
  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 80 },
    children: [new TextRun({ text: t.mosqueAlt, font, size: 18, italics: true, color: COLORS.muted })],
  }))
  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 40 },
    children: [new TextRun({
      text: `${t.title} — ${m.rangeText}${m.scope ? ` · ${m.scope}` : ''}`,
      font,
      size: 22,
      bold: true,
      color: COLORS.ink,
    })],
  }))
  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 160 },
    children: [new TextRun({ text: `${t.generated} ${m.generatedDate}`, font, size: 16, color: COLORS.subtle })],
  }))

  if (!data.categories.length) {
    children.push(textParagraph(t.empty, { font, alignment: AlignmentType.CENTER, color: COLORS.muted, spacing: { before: 240, after: 240 } }))
  } else {
    for (let index = 0; index < m.kpis.length; index += 3) {
      const group = m.kpis.slice(index, index + 3)
      const cells = group.map(kpi => cell([
        new Paragraph({
          spacing: { after: 20 },
          children: [new TextRun({ text: kpi.label, font, size: 16, color: COLORS.muted })],
        }),
        new Paragraph({
          spacing: { after: kpi.note ? 20 : 0 },
          children: [new TextRun({
            text: kpi.value,
            font,
            size: 24,
            bold: true,
            color: kpi.tone === 'in' ? COLORS.income : kpi.tone === 'out' ? COLORS.expense : COLORS.ink,
          })],
        }),
        ...(kpi.note ? [new Paragraph({
          spacing: { after: 0 },
          children: [new TextRun({ text: kpi.note, font, size: 14, color: COLORS.subtle })],
        })] : []),
      ], { width: 33.33, fill: 'FFFFFF' }))
      while (cells.length < 3) cells.push(cell('', { width: 33.33, font }))
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: tableBorders,
        rows: [new TableRow({ children: cells })],
      }))
      children.push(new Paragraph({ spacing: { after: 60 }, children: [] }))
    }

    children.push(new Paragraph({
      spacing: { before: 80, after: 160 },
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.summaryFill },
      children: runsFromNode(m.summaryNode, { font, size: 18 }),
    }))

    if (m.categoryRows.length > 0) {
      children.push(heading(t.byCategory, font))
      const headers = [t.category]
      const aligns = ['left']
      const widths = [40]
      if (m.showIncome) { headers.push(t.inc); aligns.push('right'); widths.push(20) }
      if (m.showExpense) { headers.push(t.exp); aligns.push('right'); widths.push(20) }
      if (m.both) { headers.push(t.surplusDeficit); aligns.push('right'); widths.push(20) }
      const totalWidth = widths.reduce((sum, value) => sum + value, 0)
      const normalizedWidths = widths.map(value => value / totalWidth * 100)
      const rows = m.categoryRows.map(row => {
        const diff = row.income - row.expense
        const values = [row.subrow ? `↳ ${row.category}` : row.category]
        if (m.showIncome) values.push(m.money(row.income))
        if (m.showExpense) values.push(m.money(row.expense))
        if (m.both) values.push(diff > 0 ? `+${m.money(diff)}` : m.money(diff))
        return values
      })
      const footer = [t.total]
      if (m.showIncome) footer.push(m.money(m.totalIncome))
      if (m.showExpense) footer.push(m.money(m.totalExpense))
      if (m.both) footer.push(m.net > 0 ? `+${m.money(m.net)}` : m.money(m.net))
      children.push(makeTable({ headers, rows, footer, widths: normalizedWidths, aligns, font }))
      children.push(new Paragraph({ spacing: { after: 80 }, children: [] }))
    }

    children.push(heading(m.byYear ? t.yearly : t.monthly, font))
    {
      const headers = [m.byYear ? t.year : t.month]
      const aligns = ['left']
      const widths = [40]
      if (m.showIncome) { headers.push(t.inc); aligns.push('right'); widths.push(20) }
      if (m.showExpense) { headers.push(t.exp); aligns.push('right'); widths.push(20) }
      if (m.both) { headers.push(t.net); aligns.push('right'); widths.push(20) }
      if (m.showBalance) { headers.push(t.balance); aligns.push('right'); widths.push(20) }
      const totalWidth = widths.reduce((sum, value) => sum + value, 0)
      const normalizedWidths = widths.map(value => value / totalWidth * 100)
      const rows = m.periodRows.map(row => {
        const values = [row.label]
        if (m.showIncome) values.push(m.money(row.income))
        if (m.showExpense) values.push(m.money(row.expense))
        if (m.both) values.push(m.money(row.net))
        if (m.showBalance) values.push(m.money(row.balance))
        return values
      })
      const footer = [t.total]
      if (m.showIncome) footer.push(m.money(m.totalIncome))
      if (m.showExpense) footer.push(m.money(m.totalExpense))
      if (m.both) footer.push(m.money(m.net))
      if (m.showBalance) footer.push(m.money(m.closing))
      children.push(makeTable({ headers, rows, footer, widths: normalizedWidths, aligns, font }))
      children.push(new Paragraph({ spacing: { after: 80 }, children: [] }))
    }

    children.push(heading(t.keyFacts, font))
    for (const fact of m.facts) {
      children.push(new Paragraph({
        bullet: { level: 0 },
        spacing: { after: 40 },
        children: runsFromNode(fact, { font, size: 18 }),
      }))
    }

    if (data.largestExpenses.length > 0) {
      children.push(heading(t.largestExpenses, font))
      children.push(makeTable({
        rows: data.largestExpenses.map(expense => [
          m.date(expense.date),
          `${expense.category}${m.shortNote(expense.description) ? ` — ${m.shortNote(expense.description)}` : ''}`,
          m.money(expense.amount),
        ]),
        widths: [15, 70, 15],
        aligns: ['left', 'left', 'right'],
        font,
      }))
      children.push(new Paragraph({ spacing: { after: 80 }, children: [] }))
    }

    if (filters.names && data.contributors.length > 0) {
      children.push(heading(t.topContributors, font))
      children.push(makeTable({
        rows: data.contributors.map(contributor => [
          contributor.name,
          `${m.num(contributor.count)}×`,
          m.money(contributor.amount),
        ]),
        widths: [60, 15, 25],
        aligns: ['left', 'right', 'right'],
        font,
      }))
    }
  }

  children.push(new Paragraph({
    spacing: { before: 240, after: 40 },
    border: { top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border, space: 4 } },
    children: [new TextRun({
      text: `${t.preparedBy}: ____________________    ${t.checkedBy}: ____________________`,
      font,
      size: 16,
      color: COLORS.muted,
    })],
  }))
  children.push(textParagraph(t.currency, { font, size: 16, color: COLORS.muted, spacing: { after: 0 } }))

  if (m.transactions.length > 0) {
    children.push(new Paragraph({ children: [new PageBreak()] }))
    children.push(heading(t.txTitle, font))
    children.push(textParagraph(t.txCount(m.num(m.transactions.length)), { font, size: 16, color: COLORS.muted, spacing: { after: 80 } }))
    children.push(makeTable({
      headers: [t.txDate, t.txDescription, t.txCategory, t.txType, t.txAmount],
      rows: m.transactions.map(transaction => {
        const description = [
          new Paragraph({
            spacing: { after: 0 },
            children: [new TextRun({ text: transaction.description || '—', font, size: 15, color: COLORS.ink })],
          }),
        ]
        const meta = [
          transaction.donorName,
          transaction.receiptNumber ? `${t.txReceipt} ${transaction.receiptNumber}` : '',
        ].filter(Boolean).join(' · ')
        if (meta) {
          description.push(new Paragraph({
            spacing: { after: 0 },
            children: [new TextRun({ text: meta, font, size: 14, color: COLORS.subtle })],
          }))
        }
        return [
          transaction.dateLabel,
          description,
          transaction.category,
          transaction.typeLabel,
          m.money(transaction.amount),
        ]
      }),
      widths: [11, 42, 18, 13, 16],
      aligns: ['left', 'left', 'left', 'left', 'right'],
      font,
      size: 15,
    }))
  }

  return new Document({
    creator: 'Mosque Finance Dashboard',
    title: `${t.title} — ${m.rangeText}`,
    styles: {
      default: {
        document: {
          run: { font, size: 18, color: COLORS.ink },
        },
      },
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 720, bottom: 720, left: 720, right: 720 },
        },
      },
      children,
    }],
  })
}

export function buildReportDocxBlob(options) {
  return Packer.toBlob(createReportDocument(options))
}

export function buildReportDocxBuffer(options) {
  return Packer.toBuffer(createReportDocument(options))
}

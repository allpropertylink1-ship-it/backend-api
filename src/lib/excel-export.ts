import ExcelJS from "exceljs"

interface Column {
  header: string
  key: string
  width?: number
  format?: string
}

export async function generateExcel(columns: Column[], data: Record<string, unknown>[], sheetName = "Export"): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = "All Property Link"
  const sheet = workbook.addWorksheet(sheetName)

  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width || 20,
    style: { numFmt: c.format || "@" },
  }))

  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286255" } }
  sheet.getRow(1).alignment = { horizontal: "center", vertical: "middle" }

  data.forEach((row) => sheet.addRow(row))

  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: data.length + 1, column: columns.length } }

  const buf = await workbook.xlsx.writeBuffer()
  return Buffer.from(buf)
}

import ExcelJS from "exceljs"
import type { Response } from "express"

export interface Column<T> { header: string; value: (row: T) => string | number | Date | null | undefined }

/** Streams CSV or XLSX. CSV cells are escaped and formula-injection guarded. */
export async function sendExport<T>(res: Response, name: string, format: string, rows: T[], columns: Column<T>[]) {
  const stamp = new Date().toISOString().slice(0, 10)
  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(name.slice(0, 31))
    ws.columns = columns.map((c) => ({ header: c.header, width: Math.max(12, c.header.length + 4) }))
    rows.forEach((r) => ws.addRow(columns.map((c) => c.value(r) ?? "")))
    ws.getRow(1).font = { bold: true }
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.setHeader("Content-Disposition", `attachment; filename="${name}-${stamp}.xlsx"`)
    await wb.xlsx.write(res)
    return res.end()
  }
  const esc = (v: unknown) => {
    let s = v instanceof Date ? v.toISOString() : String(v ?? "")
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [columns.map((c) => esc(c.header)).join(","), ...rows.map((r) => columns.map((c) => esc(c.value(r))).join(","))].join("\n")
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="${name}-${stamp}.csv"`)
  return res.send(csv)
}

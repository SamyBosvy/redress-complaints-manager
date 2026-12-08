/** RFC 4180 CSV. Prefixes text cells starting with = + - @ tab or CR to prevent spreadsheet formula injection. */
export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows
    .map((r) =>
      r
        .map((v) => {
          let s = v === null || v === undefined ? "" : String(v);
          // Real numbers (including negatives such as a change of -3) stay numbers; only text is neutralised.
          if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\r\n");
}

export function downloadFile(name: string, content: string, type = "text/csv;charset=utf-8", bom = true) {
  const url = URL.createObjectURL(new Blob([(bom ? "\ufeff" : "") + content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

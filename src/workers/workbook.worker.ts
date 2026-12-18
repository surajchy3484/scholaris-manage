import * as XLSX from "xlsx";
type WorkbookWorkerRequest = { buffer: ArrayBuffer; cellDates: boolean };

self.onmessage = (event: MessageEvent<WorkbookWorkerRequest>) => {
  try {
    const workbook = XLSX.read(event.data.buffer, {
      type: "array",
      cellDates: event.data.cellDates,
    });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error("That file has no readable sheet");
    self.postMessage({ rows: XLSX.utils.sheet_to_json(sheet, { defval: "" }) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Unable to read spreadsheet",
    });
  }
};

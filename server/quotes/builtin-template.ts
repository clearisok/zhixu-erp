import JSZip from "jszip";

// Only for the two versioned built-ins. Leave uploaded workbooks and business cells intact.
export async function cleanBuiltinTemplate(source: string | Uint8Array) {
  const zip = await JSZip.loadAsync(source);
  const book = zip.file("xl/workbook.xml");
  if (!book) throw new Error("Missing quote workbook");
  const xml = (await book.async("string")).replace(
    /<mc:AlternateContent\b[^>]*>\s*<mc:Choice\b[^>]*>\s*<x15ac:absPath\b[^>]*\/>\s*<\/mc:Choice>\s*<\/mc:AlternateContent>/gu, "",
  );
  if (xml.includes("absPath")) throw new Error("Unexpected workbook location metadata");
  const options = { createFolders: false, date: new Date("1980-01-01T00:00:00Z") };
  zip.file(book.name, xml, options);
  zip.file("docProps/core.xml", '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>', options);
  if (zip.file("docProps/custom.xml")) {
    zip.file("docProps/custom.xml", '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"/>', options);
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

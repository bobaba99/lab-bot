/**
 * Ambient declaration for the deep import `pdf-parse/lib/pdf-parse.js`.
 *
 * `@types/pdf-parse` only declares the package's top-level entry, but we import
 * the side-effect-free inner module (the package index runs a debug harness on
 * import in some versions). This mirrors the upstream type signature.
 */
declare module "pdf-parse/lib/pdf-parse.js" {
  interface PDFInfo {
    numpages: number;
    numrender: number;
    info: unknown;
    metadata: unknown;
    version: string;
    text: string;
  }
  function pdfParse(dataBuffer: Buffer, options?: Record<string, unknown>): Promise<PDFInfo>;
  export default pdfParse;
}

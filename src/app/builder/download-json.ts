import { downloadBlob } from "./download-blob";
export function downloadJson(text: string, filename: string) {
  downloadBlob(new Blob([text], { type: "application/json" }), filename);
}

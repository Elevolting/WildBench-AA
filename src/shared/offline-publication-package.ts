import { checksummedPublication, preparePublicationFiles } from "./matrix-publication-package";
import type { PublicationRecord } from "./matrix-publication-snapshot";
import { renderOfflineDocument } from "./offline-document";
import { offlineScript } from "./offline-runtime";

export async function buildOfflinePublicationPackage(record: PublicationRecord) {
  const { frozen, version, digest, files } = await preparePublicationFiles(record, "offline");
  // Only the fixed, local controller is allowed to run. Snapshot strings never
  // enter the script, so the hash stays identical across exports in this build.
  if (!offlineScript || /[\r\0]|<\/script/i.test(offlineScript)) throw new TypeError("离线阅读脚本格式异常。");
  const scriptDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(offlineScript));
  const policy = "sha256-" + btoa(String.fromCharCode(...new Uint8Array(scriptDigest)));
  const page = renderOfflineDocument(frozen, version, digest, policy);
  return checksummedPublication([...files, ["index.html", page]], 16 * 1024 * 1024);
}

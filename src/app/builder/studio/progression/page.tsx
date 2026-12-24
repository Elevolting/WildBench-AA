import { currentExample as example } from "../../../../shared/catalog/ranking-snapshot-data";
import { StudioWorkspace } from "../../studio-workspace";

export default function ProgressionPage() {
  return <StudioWorkspace example={example} entry="progression" />;
}

import { currentExample as example } from "../../ranking-snapshot-data";
import { StudioWorkspace } from "../../studio-workspace";

export default function PosterPage() {
  return <StudioWorkspace example={example} entry="poster" />;
}

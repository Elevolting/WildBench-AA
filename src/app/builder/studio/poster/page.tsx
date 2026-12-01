import example from "../../example.json";
import { StudioWorkspace } from "../../studio-workspace";

export default function PosterPage() {
  return <StudioWorkspace example={example} entry="poster" />;
}

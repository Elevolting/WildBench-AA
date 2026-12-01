import example from "../../example.json";
import { StudioWorkspace } from "../../studio-workspace";

export default function ProgressionPage() {
  return <StudioWorkspace example={example} entry="progression" />;
}

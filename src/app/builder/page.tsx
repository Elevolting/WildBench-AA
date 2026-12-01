import example from "./example.json";
import { RankingBuilder } from "./ranking-builder";

export default function BuilderPage() {
  return <RankingBuilder example={example} />;
}

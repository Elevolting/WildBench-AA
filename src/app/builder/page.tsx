import { currentExample as example } from "../../shared/catalog/ranking-snapshot-data";
import { RankingBuilder } from "./ranking-builder";

export default function BuilderPage() {
  return <RankingBuilder example={example} />;
}

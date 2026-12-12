import { chartExamples as existingExamples, type ChartExample } from "./chart-examples";
import { comparisonExamples } from "./comparison-examples";
import { personalityExamples } from "./personality-examples";
import { benchmarkEditionExample } from "./benchmark-edition-example";

export const chartExamples: ChartExample[] = [...existingExamples, ...comparisonExamples, ...personalityExamples, benchmarkEditionExample];

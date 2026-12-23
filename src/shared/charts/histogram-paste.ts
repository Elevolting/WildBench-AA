import { histogramColumns, parseObservationTable } from "./native-observation-table";

/** Keep the public one-value shape; inherit the same strict parsing as all
 * native observation tables, including explicit zero/null and underflow. */
export function parseHistogramPaste(input: string) {
  return parseObservationTable(input, histogramColumns).map(({ name, provider, values }) => ({
    name, provider, value: values[0],
  }));
}

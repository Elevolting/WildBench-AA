import { universityMembershipLabel, type UniversityEntry } from "./university-entries";
import styles from "./university-card-label.module.css";

export function UniversityCardLabel({ university }: { university: UniversityEntry }) {
  return <span className={styles.label}>
    <strong data-university-name="">{university.name}</strong>
    <small data-university-memberships="">{universityMembershipLabel(university)}</small>
    <small data-university-abbreviations="">{university.shortName} · {university.abbreviation}</small>
  </span>;
}

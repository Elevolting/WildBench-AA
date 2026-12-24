import { UNIVERSITY_MEMBERSHIPS, universityFilter, type UniversityFilter } from "../../shared/catalog/university-entries";
import styles from "./icon-library.module.css";

export function UniversityMembershipSelect({ id, value, onChange }: {
  id: string;
  value: UniversityFilter;
  onChange: (value: UniversityFilter) => void;
}) {
  return <select id={id} className={styles.universityFilter} aria-label="筛选高校建设类别" value={value} onChange={event => onChange(universityFilter(event.target.value))}>
    <option value="all">全部高校</option>
    {UNIVERSITY_MEMBERSHIPS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
  </select>;
}

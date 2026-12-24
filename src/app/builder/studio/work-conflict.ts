// Shared error identity without loading the work-client transport. Dedicated
// storage lanes may be imported by that transport itself.
export class WorkConflict extends Error {}

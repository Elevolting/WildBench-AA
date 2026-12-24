export type LibraryFailure = 'INVALID' | 'VERSION_CONFLICT' | 'OPERATION_CONFLICT' | 'NO_CHANGE' | 'WORK_TRASHED'

export function fail(code: LibraryFailure): never {
  throw Object.assign(new Error(code), { code })
}

export function invalid(): never {
  return fail('INVALID')
}

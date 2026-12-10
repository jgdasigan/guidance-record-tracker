const CONCURRENT_DELETIONS = 3

export async function deleteStudentRecords(
  studentIds: readonly string[],
  remove: (studentId: string) => Promise<void>,
  onProgress: (completed: number) => void,
): Promise<{ deleted: string[]; failures: Map<string, unknown> }> {
  const queue = [...new Set(studentIds)]
  const deleted: string[] = []
  const failures = new Map<string, unknown>()
  let next = 0

  async function run() {
    while (next < queue.length) {
      const studentId = queue[next++]
      try {
        await remove(studentId)
        deleted.push(studentId)
      } catch (error) {
        failures.set(studentId, error)
      }
      onProgress(deleted.length + failures.size)
    }
  }

  // Keep the number of simultaneous cleanup requests bounded for large rosters.
  await Promise.all(Array.from({ length: Math.min(CONCURRENT_DELETIONS, queue.length) }, run))
  return { deleted, failures }
}

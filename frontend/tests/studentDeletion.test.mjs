import assert from 'node:assert/strict'
import test from 'node:test'
import { deleteStudentRecords } from '../src/lib/studentDeletion.ts'

test('attempts each selected record once with bounded concurrency and reports partial success', async () => {
  const ids = ['one', 'two', 'three', 'four', 'five', 'six', 'two']
  const progress = []
  const attempts = []
  const error = new Error('Try again')
  let active = 0
  let peak = 0

  const result = await deleteStudentRecords(ids, async (id) => {
    attempts.push(id)
    peak = Math.max(peak, ++active)
    await new Promise(setImmediate)
    active -= 1
    if (id === 'two') throw error
  }, (count) => progress.push(count))

  assert.deepEqual(attempts, ['one', 'two', 'three', 'four', 'five', 'six'])
  assert.equal(peak, 3)
  assert.deepEqual(new Set(result.deleted), new Set(['one', 'three', 'four', 'five', 'six']))
  assert.deepEqual(result.failures, new Map([['two', error]]))
  assert.deepEqual(progress, [1, 2, 3, 4, 5, 6])

  const retry = await deleteStudentRecords([...result.failures.keys()], async (id) => {
    assert.equal(id, 'two')
  }, () => {})
  assert.deepEqual(retry, { deleted: ['two'], failures: new Map() })
})

test('does not send requests or report progress for an empty selection', async () => {
  const unexpected = () => assert.fail('No deletion should run')
  assert.deepEqual(await deleteStudentRecords([], unexpected, unexpected), { deleted: [], failures: new Map() })
})

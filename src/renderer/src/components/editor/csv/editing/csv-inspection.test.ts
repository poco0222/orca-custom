import { expect, it } from 'vitest'
import { mutateCsvTextDocument, parseCsvTextDocument } from '../document/csv-text-document'
import { csvInspectionRows, remapCsvInspectionSelection } from './csv-inspection'

it('clears a selection on replaced CSV content and keeps it on a locally edited record', () => {
  const document = parseCsvTextDocument('name,total\nAlice,10\nBob,20\n', ',')
  const selected = { anchor: { row: 1, column: 0 }, focus: { row: 1, column: 0 } }
  const replaced = parseCsvTextDocument('name,total\nBob,20\nAlice,10\n', ',')
  const sort = { column: 0, direction: 'ascending' } as const
  const locallyAppliedSource = mutateCsvTextDocument(document, {
    kind: 'cells',
    edits: [{ row: 1, column: 0, value: 'Zoe' }]
  })
  const previous = { document, inspectionRows: [1, 2], locallyAppliedSource }

  expect(
    remapCsvInspectionSelection(selected, previous, {
      document: replaced,
      inspectionRows: csvInspectionRows(replaced.rows, '', sort)
    })
  ).toBeNull()

  const edited = parseCsvTextDocument(locallyAppliedSource, ',')
  expect(
    remapCsvInspectionSelection(selected, previous, {
      document: edited,
      inspectionRows: csvInspectionRows(edited.rows, '', sort)
    })
  ).toEqual({ anchor: { row: 2, column: 0 }, focus: { row: 2, column: 0 } })
})

it('keeps a selection across a delimiter change only while the row is the same record', () => {
  const selected = { anchor: { row: 2, column: 0 }, focus: { row: 2, column: 0 } }
  const remap = (source: string) =>
    remapCsvInspectionSelection(
      selected,
      { document: parseCsvTextDocument(source, ','), inspectionRows: null },
      { document: parseCsvTextDocument(source, ';'), inspectionRows: null }
    )

  // Under ';' the quote is no longer at a field start, so the multiline record splits.
  expect(remap('id,note\n1,"first\nsecond"\n2,last\n')).toBeNull()
  expect(remap('id\n1\n2\n')).toEqual(selected)
})

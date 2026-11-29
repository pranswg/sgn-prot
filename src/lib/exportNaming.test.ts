import assert from 'node:assert/strict'
import test from 'node:test'
import {
  attendanceExportDocumentName,
  coverageExportLabel,
  exportFileName,
  extraOccasionExportDocumentName,
  koroExportDocumentName,
  masterListExportDocumentName,
  masterListExportGroupLabel,
  sanitizeExportName,
  suguanExportGroupLabel,
  traineeAttendanceExportDocumentName,
} from './exportNaming.ts'

test('exportFileName builds `{name} - {timestamp}.{ext}`', () => {
  assert.equal(
    exportFileName('Women Choir Suguan', 'pdf', '20261008_07-00PM'),
    'Women Choir Suguan - 20261008_07-00PM.pdf',
  )
})

test('exportFileName uppercases and dedots the extension', () => {
  assert.equal(
    exportFileName('Master List', '.xlsx', '20261008_07-00PM'),
    'Master List - 20261008_07-00PM.xlsx',
  )
  assert.equal(
    exportFileName('Audit Logs', 'JSON', '20261008_07-00PM'),
    'Audit Logs - 20261008_07-00PM.json',
  )
})

test('exportFileName defaults the timestamp to the PHT stamp', () => {
  const name = exportFileName('Trainees List', 'pdf')
  assert.match(name, /^Trainees List - \d{8}_\d{2}-\d{2}[AP]M\.pdf$/)
})

test('coverageExportLabel names the three Suguan coverage templates', () => {
  assert.equal(coverageExportLabel('midweek-2w'), 'Midweek')
  assert.equal(coverageExportLabel('weekend-2w'), 'Weekend')
  assert.equal(coverageExportLabel('one-week'), 'One Week')
  assert.equal(coverageExportLabel(undefined), '')
})

test('attendanceExportDocumentName tags the choir and the sheet title', () => {
  assert.equal(
    attendanceExportDocumentName('Sunday Service', 'aws'),
    'AWS Attendance - Sunday Service',
  )
  assert.equal(attendanceExportDocumentName('  ', 'pnk'), 'PNK Attendance')
  assert.equal(attendanceExportDocumentName('Practice'), 'AWS Attendance - Practice')
})

test('traineeAttendanceExportDocumentName tags the choir', () => {
  assert.equal(
    traineeAttendanceExportDocumentName('aws'),
    'AWS Nagsasanay Attendance',
  )
  assert.equal(
    traineeAttendanceExportDocumentName('pnk'),
    'PNK Nagsasanay Attendance',
  )
})

test('koroExportDocumentName leads with the document kind', () => {
  assert.equal(koroExportDocumentName('Sunday Choir', 'seating'), 'Koro Seating - Sunday Choir')
  assert.equal(koroExportDocumentName('Sunday Choir', 'suguan'), 'Koro Suguan - Sunday Choir')
  assert.equal(koroExportDocumentName('  ', 'seating'), 'Koro Seating')
})

test('Extra Occasion names lead with the Pagtupad date', () => {
  assert.equal(
    extraOccasionExportDocumentName('Wedding', '2026-12-12'),
    'Dec 12, 2026 Wedding Suguan',
  )
  assert.equal(
    extraOccasionExportDocumentName('  ', '2026-12-12'),
    'Dec 12, 2026 Extra Occasion Suguan',
  )
})

test('Extra Occasion names omit an absent or invalid date', () => {
  assert.equal(extraOccasionExportDocumentName('Kasal'), 'Kasal Suguan')
  assert.equal(extraOccasionExportDocumentName('  '), 'Extra Occasion Suguan')
  assert.equal(
    extraOccasionExportDocumentName('Kasal', 'not-a-date'),
    'Kasal Suguan',
  )
})

test('sanitizeExportName strips characters a file system rejects', () => {
  assert.equal(
    sanitizeExportName('Sunday: Pagsamba "7PM" <live> / feat? *9*'),
    'Sunday Pagsamba 7PM live feat 9',
  )
  assert.equal(sanitizeExportName('  spaced   out  '), 'spaced out')
})

test('suguanExportGroupLabel maps the Choirmen groups to English words', () => {
  assert.equal(suguanExportGroupLabel('babae'), 'Women Choir')
  assert.equal(suguanExportGroupLabel('lalaki'), 'Men Choir')
  assert.equal(suguanExportGroupLabel('mixed'), 'Mixed Choir')
})

test('masterListExportGroupLabel leaves the full roster unlabelled', () => {
  assert.equal(masterListExportGroupLabel('all'), '')
  assert.equal(masterListExportGroupLabel('female'), 'Women Choir')
  assert.equal(masterListExportGroupLabel('male'), 'Men Choir')
})

test('masterListExportDocumentName names the master list document', () => {
  assert.equal(masterListExportDocumentName('all'), 'AWS Master List')
  assert.equal(
    masterListExportDocumentName('female'),
    'AWS Women Choir Master List',
  )
  assert.equal(masterListExportDocumentName('male'), 'AWS Men Choir Master List')
})

test('masterListExportDocumentName tags the PNK choir', () => {
  assert.equal(masterListExportDocumentName('all', 'pnk'), 'PNK Master List')
  assert.equal(
    masterListExportDocumentName('female', 'pnk'),
    'PNK Women Choir Master List',
  )
})
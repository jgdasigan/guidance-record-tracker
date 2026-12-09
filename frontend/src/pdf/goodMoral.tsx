import { Document, Page, pdf, StyleSheet, Text, View } from '@react-pdf/renderer'

const INK = '#202020'

const styles = StyleSheet.create({
  page: {
    paddingTop: 58,
    paddingBottom: 60,
    paddingHorizontal: 82,
    fontFamily: 'Helvetica',
    fontSize: 13,
    color: INK,
    lineHeight: 1.28,
  },
  letterhead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoPlaceholder: {
    width: 58,
    height: 58,
    borderWidth: 1,
    borderColor: '#777777',
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  departmentPlaceholder: {
    width: 72,
    height: 48,
    borderWidth: 1,
    borderColor: '#777777',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    fontSize: 6,
    color: '#666666',
    textAlign: 'center',
  },
  letterheadText: {
    width: 250,
    marginHorizontal: 14,
    alignItems: 'center',
  },
  republic: {
    fontSize: 12,
    textAlign: 'center',
  },
  department: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 12,
    textAlign: 'center',
  },
  officeLine: {
    fontSize: 11,
    textAlign: 'center',
  },
  school: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 12,
    textAlign: 'center',
  },
  rule: {
    marginTop: 36,
    borderTopWidth: 1,
    borderTopColor: INK,
    borderStyle: 'dashed',
  },
  title: {
    marginTop: 38,
    fontFamily: 'Helvetica-Bold',
    fontSize: 14,
    letterSpacing: 4,
    textAlign: 'center',
    textDecoration: 'underline',
  },
  salutation: {
    marginTop: 42,
    fontFamily: 'Helvetica-Bold',
    fontSize: 13,
  },
  paragraph: {
    marginTop: 16,
    textAlign: 'justify',
    textIndent: 88,
  },
  underlinedBold: {
    fontFamily: 'Helvetica-Bold',
    textDecoration: 'underline',
  },
  dateLine: {
    marginTop: 17,
    textIndent: 74,
  },
  signature: {
    marginTop: 66,
    alignItems: 'center',
  },
  signerName: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 13,
  },
  signerTitle: {
    fontSize: 11,
  },
})

export interface GoodMoralPdfData {
  schoolName: string
  studentName: string
  studentSex: 'male' | 'female' | null
  schoolYear: string
  issuedAt: Date
  issuedAtPlace: string
  signingOfficer: string
  signingOfficerTitle: string
}

export function GoodMoralDocument({ data }: { data: GoodMoralPdfData }) {
  const studentName = data.studentName.toUpperCase()
  const subjectPronoun = data.studentSex === 'female' ? 'she' : 'he'

  return (
    <Document title={`Good Moral Certificate - ${data.studentName}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.letterhead}>
          <View style={styles.logoPlaceholder}>
            <Text style={styles.placeholderText}>SCHOOL{'\n'}LOGO</Text>
          </View>
          <View style={styles.letterheadText}>
            <Text style={styles.republic}>Republic of the Philippines</Text>
            <Text style={styles.department}>DEPARTMENT OF EDUCATION</Text>
            <Text style={styles.officeLine}>National Capital Region</Text>
            <Text style={styles.officeLine}>Division of Taguig City and Pateros</Text>
            {/* <Text style={styles.officeLine}>District 1</Text> */}
            <Text style={styles.school}>{data.schoolName.toUpperCase()}</Text>
          </View>
          <View style={styles.departmentPlaceholder}>
            <Text style={styles.placeholderText}>DEPED{'\n'}LOGO</Text>
          </View>
        </View>

        <View style={styles.rule} />
        <Text style={styles.title}>CERTIFICATION</Text>
        <Text style={styles.salutation}>TO WHOM IT MAY CONCERN:</Text>

        <Text style={styles.paragraph}>
          This is to certify that <Text style={styles.underlinedBold}>{studentName}</Text> graduated from {data.schoolName} during the school year {data.schoolYear}. This further certifies that {subjectPronoun} is a law-abiding citizen and of good moral character.
        </Text>

        <Text style={styles.paragraph}>
          This certification is issued to said <Text style={styles.underlinedBold}>{studentName}</Text> for any legal purposes it may serve.
        </Text>

        <Text style={styles.dateLine}>
          Given this {formatCertificateDate(data.issuedAt)} at {data.issuedAtPlace}.
        </Text>

        <View style={styles.signature}>
          <Text style={styles.signerName}>{data.signingOfficer.toUpperCase()}</Text>
          <Text style={styles.signerTitle}>{data.signingOfficerTitle}</Text>
        </View>
      </Page>
    </Document>
  )
}

export function renderGoodMoral(data: GoodMoralPdfData): Promise<Blob> {
  return pdf(<GoodMoralDocument data={data} />).toBlob()
}

function formatCertificateDate(date: Date): string {
  const day = date.getDate()
  const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(date)
  return `${day}${ordinalSuffix(day)} day of ${month}, ${date.getFullYear()}`
}

function ordinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return 'th'
  if (day % 10 === 1) return 'st'
  if (day % 10 === 2) return 'nd'
  if (day % 10 === 3) return 'rd'
  return 'th'
}

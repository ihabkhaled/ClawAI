import sys, zipfile, os, subprocess, struct, zlib
d = sys.argv[1]; os.chdir(d)
def w(n, b): open(n, 'wb').write(b if isinstance(b, bytes) else b.encode('utf-8'))
def png(n, W, H, k):
    rows = b''.join(b'\0' + bytes(v for x in range(W) for v in ((x*k) % 256, (y*k) % 256, (x ^ y) & 255)) for y in range(H))
    c = lambda t, b: struct.pack('>I', len(b)) + t + b + struct.pack('>I', zlib.crc32(t + b))
    w(n, b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(rows)) + c(b'IEND', b''))
png('photo.png', 800, 600, 1); png('cat.png', 640, 480, 3); png('dog.png', 500, 400, 5)
w('notes.txt', 'ALPHA notes of the trip.\nBuy bread and milk.\nThe last line of ALPHA.\n')
w('other.txt', 'OMEGA other file.\nNothing about the trip.\n')
w('people.csv', 'name,city,age\nMona,Cairo,31\nOmar,Alexandria,27\nLina,Beirut,45\nOmar,Alexandria,27\n')
def docx(n, paras):
    body = ''.join(f'<w:p><w:r><w:t xml:space="preserve">{p}</w:t></w:r></w:p>' for p in paras)
    with zipfile.ZipFile(n, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr('word/document.xml', f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}<w:sectPr/></w:body></w:document>')
docx('contract.docx', ['Rental contract BETA', 'The tenant is Omar.', 'The rent is 400 pounds a month.', 'Signed in Cairo.'])
docx('cv.docx', ['Curriculum KAPPA', 'Sara Adel, engineer.', 'Ten years of work.'])
def xlsx(n, rows):
    cell = lambda r, c, v: f'<c r="{chr(65+c)}{r+1}"><v>{v}</v></c>' if isinstance(v, int) else f'<c r="{chr(65+c)}{r+1}" t="inlineStr"><is><t>{v}</t></is></c>'
    data = ''.join(f'<row r="{r+1}">' + ''.join(cell(r, c, v) for c, v in enumerate(row)) + '</row>' for r, row in enumerate(rows))
    with zipfile.ZipFile(n, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
        z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr('xl/worksheets/sheet1.xml', f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{data}</sheetData></worksheet>')
xlsx('sales.xlsx', [['Month', 'Total'], ['January', 100], ['February', 250], ['March', 75]])
def pdf(n, pages):
    objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [' + ' '.join(f'{4+2*i} 0 R' for i in range(len(pages))) + f'] /Count {len(pages)} >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    for i, t in enumerate(pages):
        s = f'BT /F1 24 Tf 60 700 Td ({t}) Tj ET'
        objs += [f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents {5+2*i} 0 R >>', f'<< /Length {len(s)} >>\nstream\n{s}\nendstream']
    out = b'%PDF-1.4\n'; off = []
    for i, o in enumerate(objs): off.append(len(out)); out += f'{i+1} 0 obj\n{o}\nendobj\n'.encode()
    x = len(out); out += f'xref\n0 {len(objs)+1}\n0000000000 65535 f \n'.encode() + b''.join(f'{o:010d} 00000 n \n'.encode() for o in off) + f'trailer << /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n'.encode()
    w(n, out)
pdf('report.pdf', [f'Report DELTA page {p}' for p in ('one', 'two', 'three', 'four', 'five')])
pdf('invoice.pdf', ['Invoice GAMMA first', 'Invoice GAMMA second'])
def pack(n, files, *a): 
    if os.path.exists(n): os.remove(n)
    subprocess.run([r'C:\Program Files\7-Zip\7z.exe', 'a', *a, n, *files], check=True, stdout=subprocess.DEVNULL)
trip = ['notes.txt', 'photo.png']
pack('trip.zip', trip, '-tzip', '-mem=AES256', '-pTiger#2024')
pack('classic.zip', trip, '-tzip', '-mem=ZipCrypto', '-pTiger#2024')
pack('trip.7z', trip, '-mhe=on', '-pFalcon#11')
pack('open.7z', trip)
pack('plain.zip', trip, '-tzip')
pack('second.zip', ['other.txt', 'cat.png'], '-tzip')
pack('spaces.zip', trip, '-tzip', '-mem=AES256', '-pblue moon 9')
pack('spaces.7z', trip, '-mhe=on', '-pblue moon 9')
pack('digits.zip', trip, '-tzip', '-mem=AES256', '-p4821')
pack('arabic.7z', trip, '-mhe=on', '-pقمر77')

import {
  CREATE_NEW_EDITION_OPEN,
  buildCreateNewEditionUrl,
  isSafeReturnTo,
  parseCreateNewEditionParams,
} from './createEditionLinks'

describe('isSafeReturnTo', () => {
  it('accepts plain relative paths', () => {
    expect(isSafeReturnTo('/scan')).toBe(true)
    expect(isSafeReturnTo('/')).toBe(true)
    expect(isSafeReturnTo('/catalogue/editions/e1')).toBe(true)
    expect(isSafeReturnTo('/foo/bar')).toBe(true)
  })

  it('rejects backslashes, which browsers treat like slashes', () => {
    expect(isSafeReturnTo('/\\evil')).toBe(false)
    expect(isSafeReturnTo('/a\\b')).toBe(false)
    expect(isSafeReturnTo('/foo\\bar')).toBe(false)
  })

  it('rejects protocol-relative and absolute URLs', () => {
    expect(isSafeReturnTo('//evil')).toBe(false)
    expect(isSafeReturnTo('https://evil')).toBe(false)
    expect(isSafeReturnTo('http://evil/path')).toBe(false)
  })

  it('rejects empty, non-string and relative-without-slash values', () => {
    expect(isSafeReturnTo('')).toBe(false)
    expect(isSafeReturnTo(null)).toBe(false)
    expect(isSafeReturnTo(undefined)).toBe(false)
    expect(isSafeReturnTo('scan')).toBe(false)
  })
})

describe('buildCreateNewEditionUrl', () => {
  it('builds /create with the required params in deterministic order', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Red Bull',
      flavourName: 'Original',
    })

    expect(url).toBe('/create?flavourId=f1&brandName=Red+Bull&flavourName=Original&openNew=1')
  })

  it('includes ean when non-blank and returnTo when safe', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Brand',
      flavourName: 'Flavour',
      ean: '4006381333931',
      returnTo: '/scan',
    })

    expect(url).toBe(
      '/create?flavourId=f1&brandName=Brand&flavourName=Flavour&openNew=1' +
        '&ean=4006381333931&returnTo=%2Fscan',
    )
  })

  it('omits blank ean and unsafe or empty returnTo', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Brand',
      flavourName: 'Flavour',
      ean: '   ',
      returnTo: '//evil',
    })

    expect(url).toBe('/create?flavourId=f1&brandName=Brand&flavourName=Flavour&openNew=1')
  })

  it('omits a returnTo containing a backslash', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Brand',
      flavourName: 'Flavour',
      ean: '4006381333931',
      returnTo: '/\\evil.example',
    })

    expect(url).toBe(
      '/create?flavourId=f1&brandName=Brand&flavourName=Flavour&openNew=1&ean=4006381333931',
    )
    expect(new URLSearchParams(url.slice('/create?'.length)).get('returnTo')).toBeNull()
  })

  it('omits null ean and absolute returnTo', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Brand',
      flavourName: 'Flavour',
      ean: null,
      returnTo: 'https://evil',
    })

    expect(url).toBe('/create?flavourId=f1&brandName=Brand&flavourName=Flavour&openNew=1')
  })

  it('encodes names with spaces, unicode and ampersands', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Bärl & Co',
      flavourName: 'Zitrone-Limette 5.0',
    })

    const params = new URLSearchParams(url.slice('/create?'.length))
    expect(params.get('brandName')).toBe('Bärl & Co')
    expect(params.get('flavourName')).toBe('Zitrone-Limette 5.0')
  })

  it('uses the shared openNew marker value', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Brand',
      flavourName: 'Flavour',
    })

    expect(new URLSearchParams(url.slice('/create?'.length)).get('openNew')).toBe(
      CREATE_NEW_EDITION_OPEN,
    )
  })
})

describe('parseCreateNewEditionParams', () => {
  it('parses a full query string', () => {
    const result = parseCreateNewEditionParams(
      '?flavourId=f1&brandName=Red+Bull&flavourName=Original&openNew=1&ean=4006381333931&returnTo=%2Fscan',
    )

    expect(result).toEqual({
      prefilledFlavourId: 'f1',
      prefilledBrandName: 'Red Bull',
      prefilledFlavourName: 'Original',
      openNew: true,
      returnTo: '/scan',
    })
  })

  it('round-trips names with spaces, unicode and ampersands', () => {
    const url = buildCreateNewEditionUrl({
      flavourId: 'f1',
      brandName: 'Bärl & Co',
      flavourName: 'Zitrone-Limette 5.0',
      ean: '4006381333931',
      returnTo: '/scan',
    })

    const result = parseCreateNewEditionParams(url.slice('/create'.length))

    expect(result).toEqual({
      prefilledFlavourId: 'f1',
      prefilledBrandName: 'Bärl & Co',
      prefilledFlavourName: 'Zitrone-Limette 5.0',
      openNew: true,
      returnTo: '/scan',
    })
  })

  it('ignores blank and missing params', () => {
    const result = parseCreateNewEditionParams('?flavourId=%20&brandName=&openNew=')

    expect(result).toEqual({ openNew: false })
  })

  it('ignores an empty query string', () => {
    expect(parseCreateNewEditionParams('')).toEqual({ openNew: false })
  })

  it('treats openNew as true only for the exact marker value', () => {
    expect(parseCreateNewEditionParams('?openNew=1').openNew).toBe(true)
    expect(parseCreateNewEditionParams('?openNew=true').openNew).toBe(false)
    expect(parseCreateNewEditionParams('?openNew=0').openNew).toBe(false)
  })

  it('ignores unsafe returnTo values', () => {
    expect(parseCreateNewEditionParams('?returnTo=%2F%2Fevil')).toEqual({ openNew: false })
    expect(parseCreateNewEditionParams('?returnTo=https%3A%2F%2Fevil')).toEqual({ openNew: false })
    expect(parseCreateNewEditionParams('?returnTo=').openNew).toBe(false)
  })

  it('ignores a returnTo containing a backslash while parsing other params', () => {
    const result = parseCreateNewEditionParams(
      '?flavourId=f1&brandName=Brand&flavourName=Flavour&openNew=1&returnTo=%2F%5Cevil.example',
    )

    expect(result).toEqual({
      prefilledFlavourId: 'f1',
      prefilledBrandName: 'Brand',
      prefilledFlavourName: 'Flavour',
      openNew: true,
    })
    expect(result.returnTo).toBeUndefined()
    expect(parseCreateNewEditionParams('?returnTo=%2Fa%5Cb').returnTo).toBeUndefined()
  })

  it('keeps a valid relative returnTo', () => {
    const result = parseCreateNewEditionParams('?returnTo=%2Fcatalogue%2Feditions%2Fe1')

    expect(result.returnTo).toBe('/catalogue/editions/e1')
  })

  it('trims surrounding whitespace from values', () => {
    const result = parseCreateNewEditionParams(
      '?flavourId=%20f1%20&brandName=%20Brand%20&flavourName=%20Flavour%20',
    )

    expect(result.prefilledFlavourId).toBe('f1')
    expect(result.prefilledBrandName).toBe('Brand')
    expect(result.prefilledFlavourName).toBe('Flavour')
  })
})

import {
  listBrands,
  getBrand,
  createBrand,
  getFlavour,
  createFlavour,
  getEdition,
  createEdition,
  lookupEan,
  reassignEan,
  createEan,
  updateBrandName,
  updateFlavourName,
  updateEditionName,
  getBrandRevisions,
  getFlavourRevisions,
  getEditionRevisions,
  mergeEditions,
  getMerges,
  undoMerge,
  deleteEditionAdmin,
  restoreEditionAdmin,
  getDeletedEditionsAdmin,
} from './catalog'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('listBrands', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/brands and returns BrandWithCounts[]', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          id: 'b1',
          name: 'Red Bull',
          normalizedName: 'red bull',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          flavourCount: 2,
          editionCount: 5,
        },
      ]),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await listBrands()

    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Red Bull')
    expect(result[0].flavourCount).toBe(2)
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/brands', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('getBrand', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/brands/{id} with URL-encoded id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'b1',
        name: 'Red Bull',
        normalizedName: 'red bull',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        flavours: [],
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await getBrand('b1')

    expect(result.id).toBe('b1')
    expect(result.flavours).toEqual([])
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/brands/b1', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })

  it('URL-encodes special characters in the id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'b/special',
        name: 'Test',
        normalizedName: 'test',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        flavours: [],
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await getBrand('b/special')

    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/brands/b%2Fspecial', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('createBrand', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/catalog/brands with JSON body', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'b1',
        name: 'Red Bull',
        normalizedName: 'red bull',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await createBrand({ name: 'Red Bull' })

    expect(result.id).toBe('b1')
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/brands')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Red Bull' })
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('includes source when provided', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'b1',
        name: 'Test',
        normalizedName: 'test',
        source: 'OPEN_FOOD_FACTS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await createBrand({ name: 'Test', source: 'OPEN_FOOD_FACTS' })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Test', source: 'OPEN_FOOD_FACTS' })
  })
})

describe('getFlavour', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/flavours/{id} with URL-encoded id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'f1',
        brandId: 'b1',
        name: 'Original',
        normalizedName: 'original',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        brandName: 'Red Bull',
        editions: [],
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await getFlavour('f1')

    expect(result.id).toBe('f1')
    expect(result.brandName).toBe('Red Bull')
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/flavours/f1', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('createFlavour', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/catalog/flavours with JSON body', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'f1',
        brandId: 'b1',
        name: 'Original',
        normalizedName: 'original',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await createFlavour({ brandId: 'b1', name: 'Original' })

    expect(result.id).toBe('f1')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/flavours')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ brandId: 'b1', name: 'Original' })
  })
})

describe('getEdition', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/editions/{id} with URL-encoded id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'e1',
        flavourId: 'f1',
        name: '330ml',
        normalizedName: '330ml',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        flavourName: 'Original',
        brandId: 'b1',
        brandName: 'Red Bull',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await getEdition('e1')

    expect(result.id).toBe('e1')
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/editions/e1', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('createEdition', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/catalog/editions with JSON body', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'e1',
        flavourId: 'f1',
        name: '330ml',
        normalizedName: '330ml',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await createEdition({ flavourId: 'f1', name: '330ml' })

    expect(result.id).toBe('e1')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/editions')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ flavourId: 'f1', name: '330ml' })
  })
})

describe('lookupEan', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/eans/{code} and returns EanLookup', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        code: '4006381333931',
        flavourId: 'f1',
        editionId: null,
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        existing: false,
        flavour: {
          id: 'f1',
          brandId: 'b1',
          brandName: 'Red Bull',
          name: 'Original',
          normalizedName: 'original',
        },
        edition: null,
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await lookupEan('4006381333931')

    expect(result.code).toBe('4006381333931')
    expect(result.flavour?.brandName).toBe('Red Bull')
    expect(mockFetch).toHaveBeenCalledWith('/api/eans/4006381333931', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })

  it('URL-encodes the code (though EANs are digits only)', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        code: '12345678',
        flavourId: null,
        editionId: 'e1',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        existing: false,
        flavour: null,
        edition: {
          id: 'e1',
          flavourId: 'f1',
          brandId: 'b1',
          brandName: 'Test',
          flavourName: 'Test Flavour',
          name: 'Edition',
          normalizedName: 'edition',
        },
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await lookupEan('12345678')

    expect(mockFetch).toHaveBeenCalledWith('/api/eans/12345678', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('reassignEan', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/eans/{code}/reassign with JSON body and returns EanLookup', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        code: '4006381333931',
        targets: [
          {
            flavourId: 'f2',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00.000Z',
            flavour: {
              id: 'f2',
              brandId: 'b1',
              brandName: 'Red Bull',
              name: 'Tropical',
              normalizedName: 'tropical',
            },
            edition: null,
          },
        ],
        flavourId: 'f2',
        editionId: null,
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        existing: true,
        flavour: {
          id: 'f2',
          brandId: 'b1',
          brandName: 'Red Bull',
          name: 'Tropical',
          normalizedName: 'tropical',
        },
        edition: null,
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await reassignEan('4006381333931', { flavourId: 'f2' })

    expect(result.code).toBe('4006381333931')
    expect(result.targets).toHaveLength(1)
    expect(result.targets[0].flavour?.name).toBe('Tropical')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/eans/4006381333931/reassign')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ flavourId: 'f2' })
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('URL-encodes special characters in the code', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        code: 'a b/c',
        targets: [],
        flavourId: null,
        editionId: null,
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        existing: false,
        flavour: null,
        edition: null,
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await reassignEan('a b/c', { editionId: 'e1' })

    expect(mockFetch.mock.calls[0][0]).toBe('/api/eans/a%20b%2Fc/reassign')
  })

  it('includes only the provided fields in the body', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        code: '12345678',
        targets: [],
        flavourId: null,
        editionId: 'e1',
        source: 'OPEN_FOOD_FACTS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        existing: true,
        flavour: null,
        edition: {
          id: 'e1',
          flavourId: 'f1',
          brandId: 'b1',
          brandName: 'Test',
          flavourName: 'Flavour',
          name: 'Edition',
          normalizedName: 'edition',
        },
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await reassignEan('12345678', { editionId: 'e1', source: 'OPEN_FOOD_FACTS' })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(JSON.parse(String(init.body))).toEqual({ editionId: 'e1', source: 'OPEN_FOOD_FACTS' })
  })

  it('propagates API errors from the server', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: 'EAN_NOT_FOUND', message: 'Not found' } }, 404),
      )
    vi.stubGlobal('fetch', mockFetch)

    await expect(reassignEan('99999999', { flavourId: 'f1' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      code: 'EAN_NOT_FOUND',
    })
  })
})

describe('createEan', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/eans with JSON body', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        code: '4006381333931',
        flavourId: 'f1',
        editionId: null,
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        existing: false,
        flavour: {
          id: 'f1',
          brandId: 'b1',
          brandName: 'Red Bull',
          name: 'Original',
          normalizedName: 'original',
        },
        edition: null,
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await createEan({ code: '4006381333931', flavourId: 'f1' })

    expect(result.code).toBe('4006381333931')
    expect(result.existing).toBe(false)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/eans')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ code: '4006381333931', flavourId: 'f1' })
  })

  it('includes source when provided', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        code: '12345678',
        flavourId: null,
        editionId: 'e1',
        source: 'OPEN_FOOD_FACTS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        existing: true,
        flavour: null,
        edition: {
          id: 'e1',
          flavourId: 'f1',
          brandId: 'b1',
          brandName: 'Test',
          flavourName: 'Flavour',
          name: 'Edition',
          normalizedName: 'edition',
        },
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await createEan({ code: '12345678', editionId: 'e1', source: 'OPEN_FOOD_FACTS' })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(JSON.parse(String(init.body))).toEqual({
      code: '12345678',
      editionId: 'e1',
      source: 'OPEN_FOOD_FACTS',
    })
  })
})

describe('updateBrandName', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PATCHes /api/catalog/brands/{id} with JSON body {name}', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'b1',
        name: 'Red Bull Updated',
        normalizedName: 'red bull updated',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await updateBrandName('b1', 'Red Bull Updated')

    expect(result.name).toBe('Red Bull Updated')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/brands/b1')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('PATCH')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Red Bull Updated' })
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('URL-encodes special characters in the id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'b/special',
        name: 'Test',
        normalizedName: 'test',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await updateBrandName('b/special', 'Test')

    expect(mockFetch.mock.calls[0][0]).toBe('/api/catalog/brands/b%2Fspecial')
  })
})

describe('updateFlavourName', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PATCHes /api/catalog/flavours/{id} with JSON body {name}', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'f1',
        brandId: 'b1',
        name: 'Original Updated',
        normalizedName: 'original updated',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await updateFlavourName('f1', 'Original Updated')

    expect(result.name).toBe('Original Updated')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/flavours/f1')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Original Updated' })
  })

  it('URL-encodes special characters in the id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'f/special',
        brandId: 'b1',
        name: 'Test',
        normalizedName: 'test',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await updateFlavourName('f/special', 'Test')

    expect(mockFetch.mock.calls[0][0]).toBe('/api/catalog/flavours/f%2Fspecial')
  })
})

describe('updateEditionName', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PATCHes /api/catalog/editions/{id} with JSON body {name}', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'e1',
        flavourId: 'f1',
        name: '330ml Updated',
        normalizedName: '330ml updated',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
        flavourName: 'Original',
        brandId: 'b1',
        brandName: 'Red Bull',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    const result = await updateEditionName('e1', '330ml Updated')

    expect(result.name).toBe('330ml Updated')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/editions/e1')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(String(init.body))).toEqual({ name: '330ml Updated' })
  })

  it('URL-encodes special characters in the id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'e/special',
        flavourId: 'f1',
        name: 'Test',
        normalizedName: 'test',
        source: 'OURS',
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
        flavourName: 'Flavour',
        brandId: 'b1',
        brandName: 'Brand',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await updateEditionName('e/special', 'Test')

    expect(mockFetch.mock.calls[0][0]).toBe('/api/catalog/editions/e%2Fspecial')
  })
})

describe('getBrandRevisions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/brands/{id}/revisions and returns ContentRevision[]', async () => {
    const revisions = [
      {
        id: 'r1',
        entityType: 'BRAND' as const,
        entityId: 'b1',
        fieldName: 'name',
        oldValue: 'Old Name',
        newValue: 'New Name',
        changedBy: 'u1',
        changedByName: 'Alice',
        changedAt: '2026-06-01T12:00:00.000Z',
      },
    ]
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(revisions))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getBrandRevisions('b1')

    expect(result).toHaveLength(1)
    expect(result[0].newValue).toBe('New Name')
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/brands/b1/revisions', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })

  it('URL-encodes special characters in the id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', mockFetch)

    await getBrandRevisions('b/special')

    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/brands/b%2Fspecial/revisions', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('getFlavourRevisions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/flavours/{id}/revisions and returns ContentRevision[]', async () => {
    const revisions = [
      {
        id: 'r2',
        entityType: 'FLAVOUR' as const,
        entityId: 'f1',
        fieldName: 'name',
        oldValue: 'Old',
        newValue: 'New',
        changedBy: 'u2',
        changedByName: 'Bob',
        changedAt: '2026-07-01T12:00:00.000Z',
      },
    ]
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(revisions))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getFlavourRevisions('f1')

    expect(result).toHaveLength(1)
    expect(result[0].changedByName).toBe('Bob')
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/flavours/f1/revisions', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })

  it('URL-encodes special characters in the id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', mockFetch)

    await getFlavourRevisions('f/special')

    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/flavours/f%2Fspecial/revisions', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('getEditionRevisions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/editions/{id}/revisions and returns ContentRevision[]', async () => {
    const revisions = [
      {
        id: 'r3',
        entityType: 'EDITION' as const,
        entityId: 'e1',
        fieldName: 'name',
        oldValue: 'Before',
        newValue: 'After',
        changedBy: 'u3',
        changedByName: 'Charlie',
        changedAt: '2026-08-01T12:00:00.000Z',
      },
    ]
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(revisions))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getEditionRevisions('e1')

    expect(result).toHaveLength(1)
    expect(result[0].oldValue).toBe('Before')
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/editions/e1/revisions', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })

  it('URL-encodes special characters in the id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', mockFetch)

    await getEditionRevisions('e/special')

    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/editions/e%2Fspecial/revisions', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('mergeEditions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/catalog/editions/{id}/merge with targetEditionId body and returns MergeRecord', async () => {
    const record = {
      id: 'm1',
      sourceEditionId: 'e1',
      sourceEditionName: '330ml',
      targetEditionId: 'e2',
      targetEditionName: '500ml',
      canonicalEditionId: 'e2',
      mergedBy: 'u1',
      mergedByName: 'Alice',
      mergedAt: '2026-09-01T12:00:00.000Z',
      undoneAt: null,
    }
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(record))
    vi.stubGlobal('fetch', mockFetch)

    const result = await mergeEditions('e1', 'e2')

    expect(result.id).toBe('m1')
    expect(result.canonicalEditionId).toBe('e2')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/editions/e1/merge')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ targetEditionId: 'e2' })
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('URL-encodes special characters in the source edition id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'm1',
        sourceEditionId: 'e/special',
        sourceEditionName: 'Test',
        targetEditionId: 'e2',
        targetEditionName: 'Target',
        canonicalEditionId: 'e2',
        mergedBy: 'u1',
        mergedByName: 'Alice',
        mergedAt: '2026-09-01T12:00:00.000Z',
        undoneAt: null,
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await mergeEditions('e/special', 'e2')

    expect(mockFetch.mock.calls[0][0]).toBe('/api/catalog/editions/e%2Fspecial/merge')
  })
})

describe('getMerges', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/catalog/merges and returns MergeRecord[]', async () => {
    const records = [
      {
        id: 'm1',
        sourceEditionId: 'e1',
        sourceEditionName: '330ml',
        targetEditionId: 'e2',
        targetEditionName: '500ml',
        canonicalEditionId: 'e2',
        mergedBy: 'u1',
        mergedByName: 'Alice',
        mergedAt: '2026-09-01T12:00:00.000Z',
        undoneAt: null,
      },
    ]
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(records))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getMerges()

    expect(result).toHaveLength(1)
    expect(result[0].sourceEditionName).toBe('330ml')
    expect(mockFetch).toHaveBeenCalledWith('/api/catalog/merges', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('undoMerge', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/catalog/merges/{id}/undo and returns the updated MergeRecord', async () => {
    const record = {
      id: 'm1',
      sourceEditionId: 'e1',
      sourceEditionName: '330ml',
      targetEditionId: 'e2',
      targetEditionName: '500ml',
      canonicalEditionId: 'e2',
      mergedBy: 'u1',
      mergedByName: 'Alice',
      mergedAt: '2026-09-01T12:00:00.000Z',
      undoneAt: '2026-09-02T12:00:00.000Z',
      undoable: false,
    }
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(record))
    vi.stubGlobal('fetch', mockFetch)

    const result = await undoMerge('m1')

    expect(result.id).toBe('m1')
    expect(result.undoneAt).toBe('2026-09-02T12:00:00.000Z')
    expect(result.undoable).toBe(false)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/catalog/merges/m1/undo')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('URL-encodes special characters in the merge id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'm/special',
        sourceEditionId: 'e1',
        sourceEditionName: '330ml',
        targetEditionId: 'e2',
        targetEditionName: '500ml',
        canonicalEditionId: 'e2',
        mergedBy: 'u1',
        mergedByName: 'Alice',
        mergedAt: '2026-09-01T12:00:00.000Z',
        undoneAt: '2026-09-02T12:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await undoMerge('m/special')

    expect(mockFetch.mock.calls[0][0]).toBe('/api/catalog/merges/m%2Fspecial/undo')
  })
})

describe('deleteEditionAdmin', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/admin/editions/{id}/delete and returns the result', async () => {
    const result = {
      id: 'e1',
      name: '330ml',
      flavourId: 'f1',
      deleted: true,
      deletedAt: '2026-10-01T12:00:00.000Z',
      deletedBy: 'u1',
    }
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(result))
    vi.stubGlobal('fetch', mockFetch)

    const parsed = await deleteEditionAdmin('e1')

    expect(parsed.id).toBe('e1')
    expect(parsed.deleted).toBe(true)
    expect(parsed.deletedAt).toBe('2026-10-01T12:00:00.000Z')
    expect(parsed.deletedBy).toBe('u1')
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/admin/editions/e1/delete')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('URL-encodes special characters in the edition id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'e/special',
        name: 'Test',
        flavourId: 'f1',
        deleted: true,
        deletedAt: '2026-10-01T12:00:00.000Z',
        deletedBy: 'u1',
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await deleteEditionAdmin('e/special')

    expect(mockFetch.mock.calls[0][0]).toBe('/api/admin/editions/e%2Fspecial/delete')
  })
})

describe('restoreEditionAdmin', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/admin/editions/{id}/restore and returns the result', async () => {
    const result = {
      id: 'e1',
      name: '330ml',
      flavourId: 'f1',
      deleted: false,
      deletedAt: null,
      deletedBy: null,
    }
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(result))
    vi.stubGlobal('fetch', mockFetch)

    const parsed = await restoreEditionAdmin('e1')

    expect(parsed.id).toBe('e1')
    expect(parsed.deleted).toBe(false)
    expect(parsed.deletedAt).toBeNull()
    expect(parsed.deletedBy).toBeNull()
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/admin/editions/e1/restore')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('URL-encodes special characters in the edition id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'e/special',
        name: 'Test',
        flavourId: 'f1',
        deleted: false,
        deletedAt: null,
        deletedBy: null,
      }),
    )
    vi.stubGlobal('fetch', mockFetch)

    await restoreEditionAdmin('e/special')

    expect(mockFetch.mock.calls[0][0]).toBe('/api/admin/editions/e%2Fspecial/restore')
  })
})

describe('getDeletedEditionsAdmin', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/admin/editions/deleted and returns DeletedEdition[] newest first', async () => {
    const deleted = [
      {
        id: 'e2',
        name: '500ml',
        flavourId: 'f1',
        flavourName: 'Original',
        brandId: 'b1',
        brandName: 'Red Bull',
        deleted: true,
        deletedAt: '2026-10-02T12:00:00.000Z',
        deletedBy: 'u1',
        deletedByName: 'Alice',
      },
      {
        id: 'e1',
        name: '330ml',
        flavourId: 'f1',
        flavourName: 'Original',
        brandId: 'b1',
        brandName: 'Red Bull',
        deleted: true,
        deletedAt: '2026-10-01T12:00:00.000Z',
        deletedBy: null,
        deletedByName: null,
      },
    ]
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(deleted))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getDeletedEditionsAdmin()

    expect(result).toHaveLength(2)
    // Server order (newest first) is preserved.
    expect(result[0].id).toBe('e2')
    expect(result[1].id).toBe('e1')
    expect(result[0].deletedByName).toBe('Alice')
    expect(mockFetch).toHaveBeenCalledWith('/api/admin/editions/deleted', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from 'react'
import { ChartLine, Copy, Download, Plus, X } from 'lucide-react'
import { toBlob } from 'html-to-image'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { CollectionScanBar } from '@/components/collection-scan-bar'
import { PanelHeader } from '@/components/panel-header'
import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { chainBySlug } from '@/config/chains'
import { useWalletGroups } from '@/hooks/data/use-wallets'
import { exportCard as saveCard } from '@/lib/card/card-export'
import { persistImages, readImageFile } from '@/lib/card/card-images'
import { quoteFailureMessage } from '@/lib/chain/price'
import { toMessage } from '@/lib/core/message'
import { getCollection } from '@/lib/opensea/index'
import {
  COLLECTION_NOT_RECOGNISED,
  readRefusalFor,
  resolveCollectionSource,
} from '@/lib/collection-source'
import { backfillQuote, upsertPnlRecord } from '@/lib/pnl/pnl-records'
import { fetchCollectionTrades, summarize } from '@/lib/pnl/pnl-trades'
import { cn } from '@/lib/utils'
import { listWallets, uid, type StoredWallet } from '@/lib/wallet/wallets'
import { CardPreview, formats } from './card-preview'
import type { Format, ImagePosition } from './card-preview'
import { MAX_IMAGES, pnlCard, usePnlCard } from './card-state'

const DEFAULT_POSITION: ImagePosition = { x: 50, y: 50 }

// The studio mat behind the card: a quiet dot grid, not a texture that competes
// with the preview.
const STUDIO_MAT: CSSProperties = {
  backgroundImage:
    'radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 0)',
  backgroundSize: '16px 16px',
}

// A logo the browser cannot re-fetch should blank the image, not fail the copy.
const BLANK_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

export function PnlCardPage() {
  const {
    collectionUrl,
    collection,
    walletIds,
    format,
    uploads,
    activeImageId,
    positions,
    version,
    read,
    save,
    quote,
  } = usePnlCard()
  const [running, setRunning] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [copying, setCopying] = useState(false)
  const [wallets, setWallets] = useState<StoredWallet[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const savedUploads = useRef(uploads)
  const { groups } = useWalletGroups()
  const chain = collection === null ? undefined : chainBySlug(collection.chain)
  const explorerApi = chain?.explorerApi ?? ''
  const contract = collection?.contractAddress ?? ''
  const wrappedNative = chain?.wrappedNative ?? ''
  const addresses = wallets
    .filter((wallet) => walletIds.includes(wallet.id))
    .map((wallet) => wallet.address)
    .join(',')
  const requestKey =
    explorerApi === '' || contract === '' || addresses === ''
      ? ''
      : `${explorerApi}|${contract}|${addresses}`
  const shownRead = read !== null && read.key === requestKey ? read : null
  const stats = shownRead?.stats ?? null
  // A re-check of the same request bumps the version, and the card keeps showing
  // the previous numbers until the new read lands. Only the write waits for it.
  const freshRead =
    shownRead !== null && shownRead.version === version ? shownRead : null
  const statsLoading =
    requestKey !== '' &&
    (read === null || read.key !== requestKey || read.version !== version)
  const busy = running || statsLoading

  useEffect(() => {
    let cancelled = false

    listWallets()
      .then((all) => {
        if (!cancelled) setWallets(all)
      })
      .catch((failure) => {
        if (!cancelled) {
          toast.error(toMessage(failure))
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    void pnlCard.loadQuote()
  }, [])

  // The card renders no USD figure only when the read failed and left none, so
  // that reason has to reach the operator; the data having no value looks
  // identical otherwise.
  useEffect(() => {
    const failure = quote.failure
    if (failure === null || failure.kind === 'missing-key') return
    if (quote.price !== null) return
    toast.error(`The card has no USD figure: ${quoteFailureMessage(failure)}`, {
      id: 'pnl-price-error',
    })
  }, [quote.failure, quote.price])

  // A re-check of the same collection keeps the same request key, so the version
  // is what makes the chain read happen again. A remount finds the answer still
  // in the store and skips the read entirely.
  useEffect(() => {
    if (requestKey === '') return
    if (read !== null && read.key === requestKey && read.version === version) {
      if (read.truncated) {
        toast.info('These numbers only cover the newest transfers', {
          id: 'pnl-truncated',
        })
      }
      if (read.unpriced) {
        toast.info('Some trades are left out because their payment is unclear', {
          id: 'pnl-unpriced',
        })
      }
      if (read.error !== null) {
        toast.error(read.error, { id: 'pnl-read-error' })
      }
      return
    }

    let cancelled = false
    const controller = new AbortController()

    fetchCollectionTrades(
      explorerApi,
      contract,
      addresses.split(','),
      wrappedNative,
      controller.signal,
    )
      .then(({ trades, truncated, unpriced }) => {
        if (cancelled) return
        pnlCard.setRead({
          key: requestKey,
          version,
          stats: summarize(trades),
          truncated,
          unpriced,
          error: null,
          at: Date.now(),
        })
        if (truncated) {
          toast.info('These numbers only cover the newest transfers', {
            id: 'pnl-truncated',
          })
        }
        if (unpriced) {
          toast.info('Some trades are left out because their payment is unclear', {
            id: 'pnl-unpriced',
          })
        }
      })
      .catch((failure) => {
        if (cancelled) return
        const message = toMessage(failure)
        pnlCard.setRead({
          key: requestKey,
          version,
          stats: null,
          truncated: false,
          unpriced: false,
          error: message,
          at: Date.now(),
        })
        toast.error(message, { id: 'pnl-read-error' })
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [
    explorerApi,
    contract,
    addresses,
    wrappedNative,
    requestKey,
    version,
    read,
  ])

  // The write belongs to the check, so it is keyed on the read's own timestamp
  // and only fires for the request that produced it. A remount replays the
  // stored read but writes nothing, and a new collection or wallet set cannot
  // inherit the previous check's numbers while its own read is still missing.
  useEffect(() => {
    if (freshRead === null || freshRead.stats === null) return
    if (collection === null || addresses === '') return
    if (freshRead.stats.held + freshRead.stats.sold === 0) return

    // A remount replays the stored read without saving it again; the only write
    // it may make is the missing quote for the row that read already saved.
    if (save !== null && save.at === freshRead.at) {
      if (save.failed || save.price !== null || quote.price === null) return
      backfillQuote(collection.contractAddress, freshRead.at, quote.price)
        .then(() => {
          pnlCard.markSaved(freshRead.at, quote.price)
        })
        .catch((failure: unknown) => {
          toast.error(toMessage(failure))
        })
      return
    }

    const price = quote.price
    upsertPnlRecord({
      slug: collection.slug,
      name: collection.name,
      imageUrl: collection.imageUrl,
      chain: collection.chain,
      contract: collection.contractAddress,
      wallets: addresses.split(','),
      stats: freshRead.stats,
      truncated: freshRead.truncated,
      unpriced: freshRead.unpriced,
      ethPriceUsd: price,
      now: freshRead.at,
    })
      .then((saved) => {
        // The store can keep an older complete row over this read, so the
        // marker has to carry the price that row holds, not the one sent.
        pnlCard.markSaved(freshRead.at, saved.ethPriceUsd)
      })
      .catch((failure: unknown) => {
        // The read has been handled, so a remount must not try it again and
        // recreate a row the monthly page deleted. A re-check retries the save.
        pnlCard.markFailed(freshRead.at)
        toast.error(toMessage(failure))
      })
  }, [freshRead, collection, addresses, quote.price, save])

  useEffect(() => {
    // Mounting would write the list the browser already holds, which can only
    // toast a storage error the user did not cause.
    if (savedUploads.current === uploads) return
    savedUploads.current = uploads
    const stored = persistImages(uploads)
    if (stored === 'quota') {
      toast.error('Images are too large to save in this browser')
    }
    if (stored === 'blocked') {
      toast.error('This browser will not store images, so the card resets on reload')
    }
  }, [uploads])

  const active =
    uploads.find((image) => image.id === activeImageId) ?? uploads[0] ?? null
  const position =
    active === null ? DEFAULT_POSITION : (positions[active.id] ?? DEFAULT_POSITION)

  async function check() {
    const source = resolveCollectionSource(collectionUrl)
    if (source === null) {
      toast.error(COLLECTION_NOT_RECOGNISED)
      return
    }
    const refusal = readRefusalFor(source)
    if (refusal !== null) {
      toast.error(refusal)
      return
    }
    if (walletIds.length === 0) {
      toast.error('Select a wallet first')
      return
    }
    if (addresses === '') {
      toast.error('The selected wallets are no longer available')
      return
    }

    setRunning(true)
    try {
      const info = await getCollection(source.slug)
      pnlCard.setCollection(info)
      void pnlCard.loadQuote()
      const chainEntry = chainBySlug(info.chain)
      if (chainEntry === undefined || chainEntry.explorerApi === '') {
        toast.error(
          `PnL is not available on ${chainEntry?.name ?? info.chain}`,
        )
        return
      }
      pnlCard.bumpVersion()
    } catch (failure) {
      toast.error(toMessage(failure))
    } finally {
      setRunning(false)
    }
  }

  function moveImage(next: ImagePosition) {
    if (active === null) return
    pnlCard.setPosition(active.id, next)
  }

  async function pickImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file === undefined) return

    try {
      const src = await readImageFile(file)
      pnlCard.setUploads((current) =>
        current.length >= MAX_IMAGES
          ? current
          : [...current, { id: uid(), src, label: file.name }],
      )
    } catch {
      toast.error('Could not read that image')
    }
  }

  function removeImage(id: string) {
    pnlCard.setUploads((current) =>
      current.filter((image) => image.id !== id),
    )
  }

  async function exportCard() {
    const node = cardRef.current
    if (node === null) return

    setExporting(true)
    try {
      const outcome = await saveCard(
        node,
        `${collection?.slug ?? 'pnl'}-card.png`,
      )
      if (outcome === 'saved') toast.success('Card saved')
      if (outcome === 'downloaded') {
        toast.success('Card saved to your Downloads folder')
      }
    } catch (failure) {
      toast.error(toMessage(failure))
    } finally {
      setExporting(false)
    }
  }

  async function copyImage() {
    const node = cardRef.current
    if (node === null) return
    if (navigator.clipboard?.write === undefined) {
      toast.error('This browser cannot copy images')
      return
    }

    setCopying(true)
    try {
      const { width, height } = node.getBoundingClientRect()
      if (width === 0 || height === 0) {
        throw new Error('The card is not on screen')
      }
      const blob = await toBlob(node, {
        width: Math.round(width),
        height: Math.round(height),
        pixelRatio: 2,
        imagePlaceholder: BLANK_PIXEL,
      })
      if (blob === null) {
        throw new Error('The card could not be rendered as an image')
      }
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }),
      ])
      toast.success('Card copied to clipboard')
    } catch (failure) {
      toast.error(toMessage(failure))
    } finally {
      setCopying(false)
    }
  }

  return (
    <Tabs
      value={format}
      onValueChange={(value) => {
        if ((formats as readonly string[]).includes(value)) {
          pnlCard.setFormat(value as Format)
        }
      }}
      className="flex flex-1 flex-col gap-4 p-6"
    >
      <CollectionScanBar
        inputId="collection-url"
        url={collectionUrl}
        onUrlChange={pnlCard.setCollectionUrl}
        groups={groups}
        selectedWallets={walletIds}
        onWalletsChange={pnlCard.setWalletIds}
        walletLabelId="wallet-label"
        actionLabel="Check PnL"
        actionIcon={<ChartLine />}
        actionDisabled={busy || collectionUrl.trim() === ''}
        busy={busy}
        onAction={() => void check()}
      />

      {quote.failure?.kind === 'missing-key' && quote.price === null && (
        <p role="status" className="text-muted-foreground text-sm">
          Add a CoinMarketCap key in{' '}
          <Link to="/settings" className="underline underline-offset-4">
            Settings
          </Link>{' '}
          to show a USD figure.
        </p>
      )}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="flex min-h-0 flex-col gap-0 py-0">
          <PanelHeader title="Preview" subtitle={active?.label ?? ''} />
          <div
            style={STUDIO_MAT}
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6"
          >
            {formats.map((option) => (
              <TabsContent
                key={option}
                value={option}
                className="flex min-h-0 w-full flex-1 items-center justify-center [container-type:size] focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <CardPreview
                  cardRef={option === format ? cardRef : null}
                  format={option}
                  name={collection?.name ?? ''}
                  logo={collection?.imageUrl ?? ''}
                  image={active}
                  position={position}
                  onPosition={moveImage}
                  price={quote.price}
                  priceLoading={quote.loading}
                  stats={stats}
                />
              </TabsContent>
            ))}
            <p className="text-muted-foreground shrink-0 text-[11px] tabular-nums">
              {format === 'Landscape' ? '959 × 600' : '600 × 959'} px
            </p>
          </div>
        </Card>

        <Card className="flex min-h-0 flex-col justify-start gap-4 p-4">
          <div className="flex flex-col gap-2">
            <span className="text-muted-foreground text-xs font-medium">
              Format
            </span>
            <SegmentedControl
              options={formats.map((option) => ({
                value: option,
                label: option,
              }))}
              value={format}
              onValueChange={pnlCard.setFormat}
              ariaLabel="Format"
              fullWidth
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-muted-foreground text-xs font-medium">
              Artwork
            </span>
            <div className="grid grid-cols-2 gap-2">
              {uploads.map((image) => (
                <div key={image.id} className="relative">
                  <button
                    type="button"
                    aria-label={
                      image.label === '' ? 'Collection image' : image.label
                    }
                    aria-pressed={image.id === active?.id}
                    onClick={() => pnlCard.setActiveImageId(image.id)}
                    className={cn(
                      'block aspect-[16/10] w-full overflow-hidden rounded-lg border',
                      image.id === active?.id && 'ring-2 ring-ring',
                    )}
                  >
                    <img
                      src={image.src}
                      alt=""
                      className="size-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${image.label === '' ? 'image' : image.label}`}
                    onClick={() => removeImage(image.id)}
                    className="bg-background text-muted-foreground hover:text-foreground absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
              {uploads.length < MAX_IMAGES && (
                <button
                  type="button"
                  aria-label="Add image"
                  onClick={() => fileInput.current?.click()}
                  className="text-muted-foreground hover:text-foreground hover:bg-muted/50 flex aspect-[16/10] w-full items-center justify-center rounded-lg border border-dashed"
                >
                  <Plus className="size-4" />
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={pickImage}
            />
          </div>

          <div className="mt-auto -mx-4 -mb-4 flex shrink-0 flex-col gap-2 border-t p-4">
            <Button
              variant="default"
              className="h-10 w-full"
              onClick={() => void exportCard()}
              disabled={exporting}
            >
              {exporting ? <Spinner /> : <Download />}
              Export PNG
            </Button>
            <Button
              variant="outline"
              className="h-10 w-full"
              onClick={() => void copyImage()}
              disabled={copying}
            >
              {copying ? <Spinner /> : <Copy />}
              Copy image
            </Button>
          </div>
        </Card>
      </div>
    </Tabs>
  )
}

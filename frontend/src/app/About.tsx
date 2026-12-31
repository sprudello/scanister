import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { navigate } from './router'

type Props = {
  onBack?: () => void
}

/**
 * Attribution page (ADR-006): Open Food Facts data (ODbL) and photos
 * (CC BY-SA), plus Scanister's own MIT license. Reachable from the scan
 * screen and the Me tab.
 */
export default function About({ onBack }: Props) {
  const handleBack = () => {
    if (onBack) {
      onBack()
      return
    }
    navigate('/')
  }

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pt-[calc(24px+env(safe-area-inset-top))] pb-[calc(24px+env(safe-area-inset-bottom))]">
      <header>
        <h1 className="m-0 text-2xl font-bold text-accent-text">{en.about.title}</h1>
      </header>

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.about.offHeading}</h2>
        <p className="m-0 text-sm">{en.about.offDataNote}</p>
        <a
          href="https://opendatacommons.org/licenses/odbl/1-0/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center self-start text-accent-text underline hover:text-accent-text"
        >
          {en.about.odblLicenseLinkLabel}
        </a>
        <p className="m-0 text-sm">{en.about.offPhotosNote}</p>
        <a
          href="https://creativecommons.org/licenses/by-sa/4.0/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center self-start text-accent-text underline hover:text-accent-text"
        >
          {en.about.ccBySaLicenseLinkLabel}
        </a>
        <a
          href="https://world.openfoodfacts.org"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center self-start text-accent-text underline hover:text-accent-text"
        >
          {en.about.offLinkLabel}
        </a>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.about.scanisterHeading}</h2>
        <p className="m-0 text-sm">{en.about.scanisterLicenseNote}</p>
      </Card>

      <Button variant="secondary" onClick={handleBack}>
        {en.about.back}
      </Button>
    </main>
  )
}

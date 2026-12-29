import { en } from '../../i18n/en'
import { applyServiceWorkerUpdate } from '../../pwa/registerServiceWorker'
import Button from './Button'
import Card from './Card'

type Props = {
  onReload?: () => void
}

export default function UpdateBanner({ onReload }: Props) {
  const handleReload = () => {
    if (onReload) {
      onReload()
    } else {
      applyServiceWorkerUpdate()
    }
  }

  return (
    <Card role="status" className="flex flex-col gap-3 border border-text-muted">
      <p className="text-text">{en.pwa.updateAvailable}</p>
      <Button variant="secondary" onClick={handleReload} className="self-start">
        {en.pwa.reload}
      </Button>
    </Card>
  )
}

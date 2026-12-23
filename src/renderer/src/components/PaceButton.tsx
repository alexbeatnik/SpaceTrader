import { useGameStore } from '../store/gameStore'
import { useI18n } from '../hooks/useI18n'
import { FAST_FORWARD } from '../util/pace'

/** Speeds up the overlay it sits in, or puts it back. The choice is remembered. */
export function PaceButton(): React.JSX.Element {
  const fast = useGameStore((s) => s.fastForward)
  const toggle = useGameStore((s) => s.toggleFastForward)
  const { t } = useI18n()
  return (
    <button className="btn btn-sm warp-skip" onClick={toggle}>
      {fast ? t('warp.normalSpeed') : t('warp.speedUp', { times: FAST_FORWARD })}
    </button>
  )
}

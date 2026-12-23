import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { useI18n } from '../hooks/useI18n'
import {
  currentSystem,
  TRADE_GOODS,
  GOOD_IDS,
  isSpecialGood,
  freeCargoBays,
  questDemand,
  marketBuyPrice,
  isContractEmbargoed,
  bestKnownBuyer,
  type GoodId
} from '@game/index'
import { goodName } from '@i18n/index'
import { fmt } from '../util/format'
import { AmountModal } from '../components/AmountModal'

type Dialog = { mode: 'buy' | 'sell'; good: GoodId } | null

export function MarketScreen(): React.JSX.Element {
  const game = useGameStore((s) => s.game)!
  const buy = useGameStore((s) => s.buy)
  const sell = useGameStore((s) => s.sell)
  const { t } = useI18n()
  const [dialog, setDialog] = useState<Dialog>(null)
  const sys = currentSystem(game)
  // What the active contracts still want, so the player can stock up here.
  const demand = questDemand(game)

  // Quote the price the engine will actually charge, not the shelf price: the
  // Trader skill discounts it, so the two must be read from the same helper or
  // the totals shown here do not match what leaves the account.
  const unitBuyPrice = (id: GoodId): number => marketBuyPrice(game, id)

  const maxBuy = (id: GoodId): number => {
    const price = unitBuyPrice(id)
    if (price <= 0) return 0
    return Math.min(sys.qty[id], freeCargoBays(game.ship), Math.floor(game.credits / price))
  }

  return (
    <div>
      <div className="screen-title">💱 {t('market.title')}</div>
      <div className="screen-sub">{sys.nameId}</div>

      <div className="panel">
        {/* data-label on every cell is what lets the narrow layout restack this
            into one card per commodity: the label moves out of the header and
            in beside its own value. */}
        <table className="stacked-table">
          <thead>
            <tr>
              <th>{t('market.good')}</th>
              <th className="num">{t('market.available')}</th>
              <th className="num">{t('market.buyPrice')}</th>
              <th className="num">{t('market.sellPrice')}</th>
              <th className="num">{t('market.inHold')}</th>
              <th className="num" title={t('market.questNeedHint')}>{t('market.questNeed')}</th>
              <th className="num">{t('common.profit')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {GOOD_IDS.filter(
              (id) =>
                !isSpecialGood(id) ||
                sys.buyPrice[id] > 0 ||
                sys.sellPrice[id] > 0 ||
                game.ship.cargo[id] > 0
            ).map((id) => {
              const good = TRADE_GOODS[id]
              const held = game.ship.cargo[id]
              const buyP = unitBuyPrice(id)
              // This planet is waiting on a delivery of it, so it has none to sell.
              const embargoed = isContractEmbargoed(game, id)
              const sellP = sys.sellPrice[id]
              const need = demand[id]
              // Only for what could actually be shipped out of here.
              const buyer = held > 0 || buyP > 0 ? bestKnownBuyer(game, id) : null
              const profit = held > 0 && sellP > 0 ? (sellP - game.buyingPrice[id]) * held : 0
              return (
                <tr key={id} className="row-hover">
                  <td className="stacked-title">
                    {goodName(id)}
                    {good.illegal && <span className="illegal-tag">{t('market.illegal')}</span>}
                    {buyer && (
                      <div className="market-hint" title={t('market.bestBuyerHint')}>
                        ↗{' '}
                        {t('market.bestBuyer', {
                          system: game.systems[buyer.systemId].nameId,
                          price: fmt(buyer.price),
                          distance: buyer.distance
                        })}
                      </div>
                    )}
                  </td>
                  <td className="num muted" data-label={t('market.available')}>
                    {sys.qty[id] > 0 ? sys.qty[id] : '—'}
                  </td>
                  <td className="num" data-label={t('market.buyPrice')}>
                    {buyP > 0 ? (
                      fmt(buyP)
                    ) : embargoed ? (
                      <span className="warn-text" title={t('market.embargoHint')}>
                        {t('market.embargo')}
                      </span>
                    ) : (
                      <span className="muted">{t('market.notSold')}</span>
                    )}
                  </td>
                  <td className="num" data-label={t('market.sellPrice')}>
                    {sellP > 0 ? fmt(sellP) : <span className="muted">{t('market.notWanted')}</span>}
                  </td>
                  <td className="num" data-label={t('market.inHold')}>{held > 0 ? held : '—'}</td>
                  <td className="num" data-label={t('market.questNeed')}>
                    {need ? (
                      <span
                        className={need.missing > 0 ? 'neg' : 'pos'}
                        style={{ fontWeight: 600 }}
                        title={t('market.questNeedFor', {
                          systems: need.targets
                            .map((id) => game.systems[id]?.nameId ?? '')
                            .filter(Boolean)
                            .join(', ')
                        })}
                      >
                        {need.have}/{need.required}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td
                    className={`num ${profit > 0 ? 'pos' : profit < 0 ? 'neg' : 'muted'}`}
                    data-label={t('common.profit')}
                  >
                    {held > 0 && sellP > 0 ? (profit >= 0 ? '+' : '') + fmt(profit) : '—'}
                  </td>
                  <td className="num stacked-actions">
                    <div className="stacked-actions-row">
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={maxBuy(id) <= 0}
                        onClick={() => setDialog({ mode: 'buy', good: id })}
                      >
                        {t('common.buy')}
                      </button>
                      <button
                        className="btn btn-sm"
                        disabled={held <= 0 || sellP <= 0}
                        onClick={() => setDialog({ mode: 'sell', good: id })}
                      >
                        {t('common.sell')}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {dialog && (
        <AmountModal
          title={
            dialog.mode === 'buy'
              ? t('market.buyAmount', { good: goodName(dialog.good) })
              : t('market.sellAmount', { good: goodName(dialog.good) })
          }
          max={
            dialog.mode === 'buy'
              ? maxBuy(dialog.good)
              : game.ship.cargo[dialog.good]
          }
          unitPrice={
            dialog.mode === 'buy' ? unitBuyPrice(dialog.good) : sys.sellPrice[dialog.good]
          }
          // Selling opens on the whole lot — a hold is usually emptied, not
          // sold a crate at a time. Buying still opens on one: that one spends.
          initial={dialog.mode === 'sell' ? game.ship.cargo[dialog.good] : 1}
          confirmLabel={dialog.mode === 'buy' ? t('common.buy') : t('common.sell')}
          onConfirm={(amount) => {
            if (dialog.mode === 'buy') buy(dialog.good, amount)
            else sell(dialog.good, amount)
            setDialog(null)
          }}
          onCancel={() => setDialog(null)}
        />
      )}
    </div>
  )
}


import { useCallback, useEffect, useState } from 'react'
import { Download, RefreshCw, Wallet } from 'lucide-react'
import { api, getApiError } from '../../services/api'
import {
  ErrorState,
  formatCurrency,
  formatDate,
  PageHeading,
  StatusPill,
  EmptyState,
} from '../../components/DataState'

function currencyTotals(items, field) {
  if (!items?.length) return formatCurrency(0)

  return items
    .map((item) => formatCurrency(item[field], item.currency))
    .join(' · ')
}

export default function ReconciliationPage() {
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')

  const fetchData = useCallback(() => {
    return api.get('/payments/reconciliation', {
      params: {
        ...(status ? { paymentStatus: status } : {}),
        page: 1,
        limit: 100,
      },
    })
  }, [status])

  // Used by the Refresh button.
  const load = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const response = await fetchData()
      setData(response.data?.data || null)
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [fetchData])

  // Automatically fetch data when the payment status filter changes.
  useEffect(() => {
    let active = true

    fetchData()
      .then((response) => {
        if (active) {
          setData(response.data?.data || null)
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(getApiError(requestError))
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [fetchData])

  async function exportCsv() {
    setExporting(true)
    setError('')

    try {
      const response = await api.get(
        '/payments/reconciliation/export.csv',
        {
          params: status ? { paymentStatus: status } : {},
          responseType: 'blob',
        }
      )

      const blob = new Blob([response.data], {
        type: 'text/csv;charset=utf-8',
      })

      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')

      link.href = url
      link.download = 'ledgerbridge-reconciliation.csv'

      document.body.appendChild(link)
      link.click()
      link.remove()

      window.URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setExporting(false)
    }
  }

  const summary = data?.summary || {}
  const currencyGroups = summary.byCurrency || []

  return (
    <div>
      <PageHeading
        eyebrow="WORKSPACE · CASHFLOW"
        title="Reconciliation"
        description="Track approved invoices, received payments and outstanding balances."
        actions={
          <>
            <button
              className="button button-secondary"
              onClick={load}
              disabled={loading}
            >
              <RefreshCw size={15} />
              Refresh
            </button>

            <button
              className="button button-primary"
              onClick={exportCsv}
              disabled={exporting || loading}
            >
              <Download size={15} />
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={load} />}

      <div className="metrics-grid three-metrics">
        <article className="metric-card">
          <div className="metric-top">
            Invoices in view
            <span className="metric-icon metric-teal">
              <Wallet size={18} />
            </span>
          </div>

          <strong className="metric-value">
            {loading ? '—' : summary.invoiceCount ?? 0}
          </strong>

          <p className="metric-note">
            Approved invoices matching the filter
          </p>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            Payments received
            <span className="metric-icon metric-green">
              <Wallet size={18} />
            </span>
          </div>

          <strong className="metric-value">
            {loading ? '—' : currencyTotals(currencyGroups, 'totalPaid')}
          </strong>

          <p className="metric-note">
            Totals are separated by currency
          </p>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            Outstanding balance
            <span className="metric-icon metric-violet">
              <Wallet size={18} />
            </span>
          </div>

          <strong className="metric-value">
            {loading
              ? '—'
              : currencyTotals(currencyGroups, 'totalOutstanding')}
          </strong>

          <p className="metric-note">
            Amount still due, grouped by currency
          </p>
        </article>
      </div>

      <section className="panel data-panel">
        <div className="data-toolbar">
          <span className="toolbar-caption">
            Invoice balances
          </span>

          <select
            className="field-select"
            value={status}
            onChange={(event) => {
              setLoading(true)
              setError('')
              setStatus(event.target.value)
            }}
          >
            <option value="">All payment statuses</option>

            {['UNPAID', 'PARTIALLY_PAID', 'PAID'].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="table-loading">
            Loading balances…
          </div>
        ) : data?.invoices?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Order</th>
                  <th>Due date</th>
                  <th>Ordered</th>
                  <th>Invoiced</th>
                  <th>Paid</th>
                  <th>Balance Due</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {data.invoices.map((row) => (
                  <tr key={row.invoiceId}>
                    <td>
                      <strong>{row.invoiceNumber}</strong>
                    </td>

                    <td>{row.orderNumber}</td>

                    <td>{formatDate(row.dueDate)}</td>

                    <td>
                      {formatCurrency(row.orderedAmount ?? row.invoicedAmount ?? row.invoiceAmount, row.currency)}
                    </td>

                    <td>
                      {formatCurrency(row.invoicedAmount ?? row.invoiceAmount, row.currency)}
                    </td>

                    <td>
                      {formatCurrency(row.paidAmount, row.currency)}
                    </td>

                    <td className="amount-cell">
                      {formatCurrency(
                        row.balanceDue ?? row.outstandingAmount,
                        row.currency
                      )}
                    </td>

                    <td>
                      <StatusPill status={row.paymentStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No invoice balances found"
            description="Approved invoices with payment information will appear here."
          />
        )}
      </section>
    </div>
  )
}

import { lazy, Suspense, useId, useRef, useState, type InputHTMLAttributes } from 'react'
import 'react-day-picker/style.css'
import { LoadingStatus } from './LoadingStatus.tsx'

const DayPicker = lazy(() => import('react-day-picker').then(({ DayPicker }) => ({ default: DayPicker })))

type DateInputProps = Pick<InputHTMLAttributes<HTMLInputElement>, 'name' | 'required' | 'autoComplete'> & {
  label: string
  value?: string
  onValueChange?: (value: string) => void
  withTime?: boolean
}

const hourOptions = timeOptions(24)
const minuteOptions = timeOptions(60)

function timeOptions(length: number) {
  return Array.from({ length }, (_, number) => String(number).padStart(2, '0'))
}

function dateValue(day: Date) {
  return `${String(day.getFullYear()).padStart(4, '0')}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
}

export function DateInput({ label, value, onValueChange, withTime = false, ...props }: DateInputProps) {
  const id = useId()
  const pickerId = `${id}-picker`
  const popover = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [uncontrolledValue, setUncontrolledValue] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [selected, setSelected] = useState<Date>()
  const [hour, setHour] = useState('09')
  const [minute, setMinute] = useState('00')
  const currentValue = value ?? uncontrolledValue

  function update(next: string) {
    if (value === undefined) setUncontrolledValue(next)
    onValueChange?.(next)
  }

  function apply(next: string) {
    update(next)
    popover.current?.hidePopover()
    trigger.current?.focus()
  }

  function openPicker() {
    const [day, time] = currentValue.split('T')
    const date = new Date(`${day}T12:00:00`)
    setSelected(Number.isNaN(date.getTime()) ? undefined : date)
    setHour(time?.slice(0, 2) || '09')
    setMinute(time?.slice(3, 5) || '00')
  }

  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="date-control">
        <input
          {...props}
          id={id}
          type={withTime ? 'datetime-local' : 'date'}
          value={currentValue}
          onChange={(event) => update(event.target.value)}
        />
        <button
          ref={trigger}
          type="button"
          className="date-trigger"
          popoverTarget={pickerId}
          aria-label={`Choose ${label.toLowerCase()}`}
          aria-haspopup="dialog"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4m10-4v4M3 10h18" />
          </svg>
        </button>
        <div
          ref={popover}
          id={pickerId}
          className="date-popover"
          popover="auto"
          role="dialog"
          aria-label={`Choose ${label.toLowerCase()}`}
          onToggle={(event) => {
            const opening = event.newState === 'open'
            if (opening) openPicker()
            setIsOpen(opening)
          }}
        >
          {isOpen ? (
            <>
              <Suspense fallback={<LoadingStatus>Loading calendar…</LoadingStatus>}>
                <DayPicker
                  mode="single"
                  autoFocus
                  defaultMonth={selected}
                  selected={selected}
                  onSelect={(day) => {
                    if (!day) return
                    if (withTime) setSelected(day)
                    else apply(dateValue(day))
                  }}
                />
              </Suspense>
              {withTime ? (
                <div className="date-time">
                  <div className="field">
                    <label htmlFor={`${id}-hour`}>Hour (24-hour)</label>
                    <select id={`${id}-hour`} value={hour} onChange={(event) => setHour(event.target.value)}>
                      {hourOptions.map((option) => <option key={option}>{option}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`${id}-minute`}>Minute</label>
                    <select id={`${id}-minute`} value={minute} onChange={(event) => setMinute(event.target.value)}>
                      {minuteOptions.map((option) => <option key={option}>{option}</option>)}
                    </select>
                  </div>
                </div>
              ) : null}
              {withTime || !props.required ? (
                <div className="date-actions">
                  {!props.required ? (
                    <button className="btn btn-ghost" type="button" onClick={() => apply('')}>Clear</button>
                  ) : null}
                  {withTime ? (
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={!selected}
                      onClick={() => { if (selected) apply(`${dateValue(selected)}T${hour}:${minute}`) }}
                    >
                      Apply
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

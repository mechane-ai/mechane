const base = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' } as const;
const label = new Intl.DateTimeFormat('en-US', base).format;
const expiry = new Intl.DateTimeFormat('en-US', { ...base, year: 'numeric', timeZoneName: 'short' }).format;

const title = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
  timeZone: 'UTC',
  timeZoneName: 'short',
}).format;

export const grantExpiryOptions = { format: expiry, tooltip: title } as const;
export const consoleTimestampOptions = { format: label, tooltip: title } as const;

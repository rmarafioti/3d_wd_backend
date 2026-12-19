// What a log line or a Sentry event may say about an error: its name, Prisma code and stack frames,
// never a message that can quote a query's values (an email, content).

// The error's name, with its code when it has one: a Prisma error's (P2002) or a system error's
// (ECONNREFUSED).
function errorSummary(err) {
  const name = err?.name ?? 'Error';
  return typeof err?.code === 'string' ? `${name} ${err.code}` : name;
}

// The summary, then the stack's frame lines. The message lines at the top of err.stack are
// skipped, however many lines the message runs to.
function describeError(err) {
  const frames = String(err?.stack ?? '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line));
  return [errorSummary(err), ...frames].join('\n');
}

// What an expected failure's log line says about it (a failed email, crop or revalidation). A
// Prisma error gives only its name: its message can quote the query's values, such as an email
// address. A fetch error (a timeout or a network failure) or Cloudinary's answer carries no data,
// so its message is kept.
function failureReason(err) {
  if (err.name?.startsWith('PrismaClient')) return err.name;
  return `${err.name}: ${err.message}`;
}

module.exports = { errorSummary, describeError, failureReason };

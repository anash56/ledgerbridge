function normalizeMetaStatuses(payload, configuredPhoneId) {
  // Fail closed when the expected WABA phone-number ID is not configured.
  if (!configuredPhoneId) return [];
  const statuses = [];
  for (const entry of payload?.entry || []) {
    for (const change of entry?.changes || []) {
      if (change?.field !== 'messages' || !Array.isArray(change?.value?.statuses)) continue;
      if (change?.value?.metadata?.phone_number_id !== configuredPhoneId) continue;
      for (const item of change.value.statuses) {
        if (item?.id && ['sent', 'delivered', 'read', 'failed'].includes(item.status)) statuses.push(item);
      }
    }
  }
  return statuses;
}
module.exports = { normalizeMetaStatuses };

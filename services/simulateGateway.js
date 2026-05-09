// Simulate an external payment gateway with random outcomes
module.exports.simulateExternalGateway = async function simulateExternalGateway() {
  // Random delay between 0.5s and 2s
  const delay = 500 + Math.random() * 1500;
  await new Promise(r => setTimeout(r, delay));

  // Random outcome
  const rand = Math.random();
  if (rand < 0.7) {
    // Success 70%
    return { success: true, externalId: 'ext_' + Math.floor(Math.random() * 1000000) };
  } else if (rand < 0.9) {
    // Failure 20%
    return { success: false, error: 'Gateway error' };
  } else {
    // Timeout 10%
    throw new Error('Gateway timeout');
  }
};

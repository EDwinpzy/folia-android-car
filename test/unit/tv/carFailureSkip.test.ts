import { expect, it } from 'vitest';
import { carFailureNext } from '../../../src/car/carFailureSkip';
import type { OnlineFailure } from '../../../src/services/onlineMusic/failure/onlineFailureCase';

// Distinguish one unavailable song from an outage or an account-wide restriction.
const problem = (reason: OnlineFailure['case']): OnlineFailure => ({ case: reason, operation: 'audio', facts: {} });
const missing = problem('taken-down');

it('keeps the current track for network, account, rate and unknown failures', () => {
    for (const reason of ['unreachable', 'sign-in-needed', 'account-refused', 'retry-later', 'unknown'] as const) {
        expect(carFailureNext(problem(reason), 'list', false, 4, [0])).toBeNull();
    }
    expect(carFailureNext(problem('subscription-required'), 'list', false, 4, [0])).toBe(1);
});

it('respects repeat one, the FM tail, queue bounds and the failure limit', () => {
    expect(carFailureNext(missing, 'single', false, 5, [0])).toBeNull();
    expect(carFailureNext(missing, 'list', true, 3, [2])).toBeNull();
    expect(carFailureNext(missing, 'list', false, 3, [2])).toBe(0);
    expect(carFailureNext(missing, 'list', false, 1, [0])).toBeNull();
    expect(carFailureNext(missing, 'shuffle', false, 3, [0, 2])).toBe(1);
    expect(carFailureNext(missing, 'list', false, 8, [0, 1, 2])).toBeNull();
});

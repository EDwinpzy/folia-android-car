package top.izuna.foliamajor;

import org.junit.Test;
import static org.junit.Assert.*;

// Regression cases for duplicate OEM delivery, pause and cold launches.
public class CarControlPolicyTest {
    @Test public void singlePressAcrossTwoRoutes() {
        CarControlPolicy policy = new CarControlPolicy();
        assertTrue(policy.accept(1, 87, 500));
        assertFalse(policy.accept(1, 87, 500));
        assertTrue(policy.accept(1, 87, 501));
        assertTrue(policy.accept(2, 87, 501));
        assertTrue(policy.accept(2, 88, 501));
        assertFalse(policy.accept(1, 87, 500));
    }

    @Test public void recoveryStopsOnPause() {
        CarControlPolicy policy = new CarControlPolicy();
        assertTrue(policy.checkDue(0, true));
        assertFalse(policy.checkDue(14999, true));
        assertTrue(policy.checkDue(15000, true));
        assertFalse(policy.checkDue(30000, false));
        assertTrue(policy.checkDue(30001, true));
    }

    @Test public void bootOnlyWhenEnabledAndNotAnExplicitCommand() {
        assertTrue(CarControlPolicy.resume(true, 4, 5, true));
        assertFalse(CarControlPolicy.resume(false, 4, 5, true));
        assertFalse(CarControlPolicy.resume(true, 4, 5, false));
        assertFalse(CarControlPolicy.resume(true, 4, 4, true));
        assertFalse(CarControlPolicy.resume(true, -1, 5, true));
        assertFalse(CarControlPolicy.resume(true, 5, -1, true));
    }

    @Test public void bootBroadcastDeduplicatesSameBootAndRespectsToggle() {
        assertFalse(CarControlPolicy.bootBroadcastAllowed(false, -1, 3));
        assertTrue(CarControlPolicy.bootBroadcastAllowed(true, -1, 3));
        assertFalse(CarControlPolicy.bootBroadcastAllowed(true, 3, 3));
        assertTrue(CarControlPolicy.bootBroadcastAllowed(true, 3, 4));
        assertTrue(CarControlPolicy.bootBroadcastAllowed(true, -1, -1));
    }
}

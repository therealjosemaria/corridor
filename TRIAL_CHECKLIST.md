# Lime Wheels First Physical Trial Checklist

This checklist is for the first two-phone test. It tests the product hypothesis, not commercial readiness.

## Before the test

- Use two phones in portrait mode.
- Use a willing driver and rider; the driver must not type or operate the phone while driving.
- Confirm the rider phone has location permission available for the browser.
- Confirm the Pi API is running and reachable from the test network.
- Confirm the cloud/page origin and Pi API origin are configured in the environment file.
- Confirm database initialization has been run against the intended trial database.
- Record the test date, phones/browser versions, network type, and route description.

## Happy path

1. Rider opens the Lime Wheels home page.
2. Rider taps BEGIN RIDE.
3. Confirm a fresh QR appears with the Lime Wheels wordmark underneath.
4. Driver scans the QR with the normal camera.
5. Confirm the driver receives a four-digit code.
6. Confirm the rider enters the code and sees that the driver is paired.
7. Confirm the driver sees BEGIN RIDE.
8. Driver begins the ride.
9. Confirm the rider sees ACTIVE, timer, distance, fare, and a compact map.
10. Travel a short same-direction route, approximately five minutes.
11. Confirm location samples arrive approximately every ten seconds.
12. Confirm the route map draws accepted points.
13. Rider enters the driver's PayID.
14. Rider taps FINALIZE RIDE.
15. Confirm the completed view shows FARE, duration, distance, route, and copyable PayID.
16. Confirm payment remains an external banking action and is not labelled PAID.
17. Confirm the ride appears in rider history.
18. Confirm the ride appears in public activity without PayID, exact points, session tokens, or internal IDs.

## Pairing/security checks

- Scan the same QR a second time. It must fail and must not create another driver.
- Enter an incorrect code. The pairing must remain pending.
- Exceed the failed-code limit. The pairing attempt must expire.
- Regenerate the rider QR. The old QR must fail.
- Confirm two separate rides receive unrelated public IDs.
- Confirm the pairing code is not present in the QR URL.

## Refresh and connectivity checks

- Refresh the rider page while READY; the server ride must remain.
- Close/reopen the rider browser before pairing; the guest session should be recoverable or offer QR regeneration without losing the ride.
- Temporarily disconnect one phone from the network. The server ride must not be silently completed or destroyed.
- Restore connectivity and confirm the client reconciles with server state.
- Load the cloud page while the Pi API is stopped. The page may render, but ride creation, pairing, begin, and finalize must be disabled with a service-unavailable message.

## Restart-recovery check

1. Begin an active ride.
2. Stop or restart the Pi API.
3. Reconnect the rider page.
4. Confirm the rider sees an explicit recovery decision.
5. Confirm RESUME RIDE is required before location or finalization continue.
6. Confirm declining produces terminal INTERRUPTED.
7. Confirm timing out the recovery window produces terminal INTERRUPTED.
8. Confirm an interrupted ride is not shown as normal completion, PAID, or revenue.

## GPS observations

Record:

- total samples received;
- accepted samples;
- rejected accuracy samples;
- rejected jump samples;
- first and last accepted point;
- visible distance compared with a map estimate;
- whether tunnel/building/urban conditions caused gaps;
- browser battery or thermal concerns.

Do not adjust filtering thresholds from one surprising sample. Record the observation first, then change the policy only after repeated evidence.

## Trial outcome

- [ ] Happy path completed.
- [ ] Pairing correctly blocks an unconfirmed driver.
- [ ] QR is single-use.
- [ ] GPS and fare appear understandable.
- [ ] Finalization/history/public activity are correct.
- [ ] Restart recovery is understandable.
- [ ] No PayID or exact route leaked publicly.
- [ ] Problems recorded in CURRENT_CONTEXT.md.


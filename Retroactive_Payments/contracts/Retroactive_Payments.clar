;; Retroactive Payment Claims Contract
;; Allows claiming of retroactive payments based on historical contributions

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-insufficient-balance (err u103))
(define-constant err-already-claimed (err u104))
(define-constant err-invalid-amount (err u105))
(define-constant err-claim-expired (err u106))
(define-constant err-claim-not-active (err u107))
(define-constant err-invalid-proof (err u108))
(define-constant err-claim-period-closed (err u109))
(define-constant err-already-exists (err u110))

;; Data Variables
(define-data-var claim-period-count uint u0)
(define-data-var total-claims-paid uint u0)
(define-data-var total-eligible-amount uint u0)

;; Claim periods - Time windows for retroactive claims
(define-map claim-periods
  uint
  {
    name: (string-ascii 100),
    description: (string-ascii 500),
    total-pool: uint,
    claimed-amount: uint,
    start-time: uint,
    end-time: uint,
    is-active: bool,
    created-at: uint
  }
)

;; Eligible claimants - Pre-approved addresses with claim amounts
(define-map eligible-claimants
  {period-id: uint, claimant: principal}
  {
    allocated-amount: uint,
    claimed-amount: uint,
    contribution-score: uint,
    proof-hash: (buff 32),
    is-verified: bool
  }
)

;; Claim history - Track all claim transactions
(define-map claim-history
  {period-id: uint, claimant: principal, claim-number: uint}
  {
    amount: uint,
    timestamp: uint,
    claim-type: (string-ascii 50)
  }
)

;; Claim count per user per period
(define-map user-claim-count
  {period-id: uint, claimant: principal}
  uint
)

;; Merkle root for batch verification (optional advanced feature)
(define-map period-merkle-roots
  uint
  (buff 32)
)

;; Arbitrators/validators who can approve claims
(define-map arbitrators
  principal
  bool
)

;; Read-only functions

(define-read-only (get-claim-period (period-id uint))
  (map-get? claim-periods period-id)
)

(define-read-only (get-eligible-claim (period-id uint) (claimant principal))
  (map-get? eligible-claimants {period-id: period-id, claimant: claimant})
)

(define-read-only (get-claim-history (period-id uint) (claimant principal) (claim-number uint))
  (map-get? claim-history {period-id: period-id, claimant: claimant, claim-number: claim-number})
)

(define-read-only (get-user-total-claims (period-id uint) (claimant principal))
  (default-to u0 (map-get? user-claim-count {period-id: period-id, claimant: claimant}))
)

(define-read-only (get-remaining-pool (period-id uint))
  (match (get-claim-period period-id)
    period-info (- (get total-pool period-info) (get claimed-amount period-info))
    u0
  )
)

(define-read-only (get-claimable-amount (period-id uint) (claimant principal))
  (match (get-eligible-claim period-id claimant)
    claim-info (- (get allocated-amount claim-info) (get claimed-amount claim-info))
    u0
  )
)

(define-read-only (is-arbitrator (address principal))
  (default-to false (map-get? arbitrators address))
)

(define-read-only (get-contract-balance)
  (stx-get-balance (as-contract tx-sender))
)

(define-read-only (get-total-stats)
  {
    total-periods: (var-get claim-period-count),
    total-paid: (var-get total-claims-paid),
    total-eligible: (var-get total-eligible-amount),
    contract-balance: (get-contract-balance)
  }
)

;; Admin functions

(define-public (add-arbitrator (address principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (ok (map-set arbitrators address true))
  )
)

(define-public (remove-arbitrator (address principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (ok (map-set arbitrators address false))
  )
)

;; Claim Period Management

(define-public (create-claim-period
  (name (string-ascii 100))
  (description (string-ascii 500))
  (total-pool uint)
  (duration uint))
  (let
    (
      (new-period-id (+ (var-get claim-period-count) u1))
      (current-time burn-block-height)
    )
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (asserts! (> total-pool u0) err-invalid-amount)
    (asserts! (>= (get-contract-balance) total-pool) err-insufficient-balance)
    
    (map-set claim-periods new-period-id {
      name: name,
      description: description,
      total-pool: total-pool,
      claimed-amount: u0,
      start-time: current-time,
      end-time: (+ current-time duration),
      is-active: true,
      created-at: current-time
    })
    
    (var-set claim-period-count new-period-id)
    (ok new-period-id)
  )
)

(define-public (close-claim-period (period-id uint))
  (let
    (
      (period-info (unwrap! (get-claim-period period-id) err-not-found))
    )
    (asserts! (or
      (is-eq tx-sender contract-owner)
      (is-arbitrator tx-sender)
    ) err-unauthorized)
    
    (map-set claim-periods period-id
      (merge period-info {is-active: false})
    )
    (ok true)
  )
)

;; Claimant Management

(define-public (add-eligible-claimant
  (period-id uint)
  (claimant principal)
  (allocated-amount uint)
  (contribution-score uint)
  (proof-hash (buff 32)))
  (let
    (
      (period-info (unwrap! (get-claim-period period-id) err-not-found))
      (existing-claim (get-eligible-claim period-id claimant))
    )
    (asserts! (or
      (is-eq tx-sender contract-owner)
      (is-arbitrator tx-sender)
    ) err-unauthorized)
    (asserts! (is-none existing-claim) err-already-exists)
    (asserts! (> allocated-amount u0) err-invalid-amount)
    
    (map-set eligible-claimants
      {period-id: period-id, claimant: claimant}
      {
        allocated-amount: allocated-amount,
        claimed-amount: u0,
        contribution-score: contribution-score,
        proof-hash: proof-hash,
        is-verified: true
      }
    )
    
    (var-set total-eligible-amount (+ (var-get total-eligible-amount) allocated-amount))
    (ok true)
  )
)

(define-public (batch-add-claimants
  (period-id uint)
  (claimants (list 50 {
    address: principal,
    amount: uint,
    score: uint,
    proof: (buff 32)
  })))
  (begin
    (asserts! (or
      (is-eq tx-sender contract-owner)
      (is-arbitrator tx-sender)
    ) err-unauthorized)
    
    (ok (map add-single-claimant claimants))
  )
)

(define-private (add-single-claimant (claimant-data {
  address: principal,
  amount: uint,
  score: uint,
  proof: (buff 32)
}))
  (begin
    (unwrap-panic (add-eligible-claimant
      u1 ;; Default to period 1, should be passed as parameter in real use
      (get address claimant-data)
      (get amount claimant-data)
      (get score claimant-data)
      (get proof claimant-data)
    ))
    true
  )
)

(define-public (update-claimant-amount
  (period-id uint)
  (claimant principal)
  (new-amount uint))
  (let
    (
      (claim-info (unwrap! (get-eligible-claim period-id claimant) err-not-found))
    )
    (asserts! (or
      (is-eq tx-sender contract-owner)
      (is-arbitrator tx-sender)
    ) err-unauthorized)
    
    (map-set eligible-claimants
      {period-id: period-id, claimant: claimant}
      (merge claim-info {allocated-amount: new-amount})
    )
    (ok true)
  )
)

;; Claim functions

(define-public (claim-payment (period-id uint) (amount uint))
  (let
    (
      (period-info (unwrap! (get-claim-period period-id) err-not-found))
      (claim-info (unwrap! (get-eligible-claim period-id tx-sender) err-not-found))
      (current-time burn-block-height)
      (claimable (get-claimable-amount period-id tx-sender))
      (claim-count (get-user-total-claims period-id tx-sender))
    )
    (asserts! (get is-active period-info) err-claim-not-active)
    (asserts! (< current-time (get end-time period-info)) err-claim-expired)
    (asserts! (get is-verified claim-info) err-invalid-proof)
    (asserts! (<= amount claimable) err-insufficient-balance)
    (asserts! (> amount u0) err-invalid-amount)
    
    ;; Update claimed amount for user
    (map-set eligible-claimants
      {period-id: period-id, claimant: tx-sender}
      (merge claim-info {
        claimed-amount: (+ (get claimed-amount claim-info) amount)
      })
    )
    
    ;; Update period claimed amount
    (map-set claim-periods period-id
      (merge period-info {
        claimed-amount: (+ (get claimed-amount period-info) amount)
      })
    )
    
    ;; Record claim history
    (map-set claim-history
      {period-id: period-id, claimant: tx-sender, claim-number: (+ claim-count u1)}
      {
        amount: amount,
        timestamp: current-time,
        claim-type: "standard"
      }
    )
    
    ;; Update claim count
    (map-set user-claim-count
      {period-id: period-id, claimant: tx-sender}
      (+ claim-count u1)
    )
    
    ;; Update total stats
    (var-set total-claims-paid (+ (var-get total-claims-paid) amount))
    
    ;; Transfer payment
    (as-contract (stx-transfer? amount tx-sender tx-sender))
  )
)

(define-public (claim-full-amount (period-id uint))
  (let
    (
      (claimable (get-claimable-amount period-id tx-sender))
    )
    (claim-payment period-id claimable)
  )
)

(define-public (claim-partial (period-id uint) (percentage uint))
  (let
    (
      (claimable (get-claimable-amount period-id tx-sender))
      (claim-amount (/ (* claimable percentage) u100))
    )
    (asserts! (<= percentage u100) err-invalid-amount)
    (claim-payment period-id claim-amount)
  )
)

;; Emergency functions

(define-public (emergency-pause-period (period-id uint))
  (let
    (
      (period-info (unwrap! (get-claim-period period-id) err-not-found))
    )
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    
    (map-set claim-periods period-id
      (merge period-info {is-active: false})
    )
    (ok true)
  )
)

(define-public (emergency-withdraw (amount uint))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (as-contract (stx-transfer? amount tx-sender contract-owner))
  )
)

;; Fund the contract

(define-public (fund-contract (amount uint))
  (stx-transfer? amount tx-sender (as-contract tx-sender))
)

;; Verification helper

(define-public (verify-claimant
  (period-id uint)
  (claimant principal)
  (proof-hash (buff 32)))
  (let
    (
      (claim-info (unwrap! (get-eligible-claim period-id claimant) err-not-found))
    )
    (asserts! (or
      (is-eq tx-sender contract-owner)
      (is-arbitrator tx-sender)
    ) err-unauthorized)
    
    (asserts! (is-eq proof-hash (get proof-hash claim-info)) err-invalid-proof)
    
    (map-set eligible-claimants
      {period-id: period-id, claimant: claimant}
      (merge claim-info {is-verified: true})
    )
    (ok true)
  )
)
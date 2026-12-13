# Multi-Page Management rollout

Feature entitlement is developer-controlled. No workspace was enabled by deployment. Owners cannot call the private entitlement function.

## Database migration order
1. 20261213074031 — multipage_locked_foundation
2. 20261213074136 — multipage_developer_activation_and_transfer_workflow
3. multipage_loader_assignment_rls (use the subsequent version in Supabase migration history)

## Developer activation (after signed-in acceptance and security checks)
In the authorized Supabase SQL Editor, first identify the correct workspace:
```sql
select id,name from public.workspaces order by name;
```
Then, only after approval, substitute the verified workspace UUID, agreed quota and existing business label:
```sql
select private.configure_multipage_entitlement(
  '<verified-workspace-uuid>'::uuid, true, 10, 'Existing business'
);
```
Activation assigns existing unassigned players and transactions to one default Page; it does not guess their original business. Existing expenses remain shared until explicitly allocated. The quota includes archived Pages and the default Page. Owner can create additional Pages and set Loader access. Existing game backends and merchant closings remain shared.

A previously activated workspace that is disabled keeps all records and assignments. New player/ticket writes are paused until re-enabled, rather than merging the Pages. Never disable a live workspace without notifying the Owner.

Page contribution uses historical transaction purchase-rate snapshots, merchant fees, cash-out debits and direct Page expenses. Shared expenses and backend purchase cash outflows are separate; no automatic allocation or proportional split is assumed. A transfer changes the player's current assignment, not the original Page of historical tickets.

No developer browser control panel or automatic production recovery is included in this release. The authenticated app cannot modify its own entitlement. Do not grant execution of the private function to app roles. Browser end-to-end tests and full security review are release gates for activation.

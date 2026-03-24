# ViralVine - Launch Day Checklist

**Launch Date:** _______________  
**Launch Time:** _______________  
**Launch Captain:** _______________

---

## 📋 Pre-Launch (T-24 hours)

- [ ] **All teams present and briefed** (11:00 AM)
  - Backend team
  - Frontend team
  - Mobile team
  - DevOps team
  - Support team
  - Security team

- [ ] **Infrastructure verified**
  - [ ] Production database backup taken
  - [ ] Database migration scripts tested
  - [ ] Redis cache initialized
  - [ ] SSL/TLS certificates valid (check expiry)
  - [ ] DNS ready to switch
  - [ ] CDN cache purged
  - [ ] Load balancer configured

- [ ] **Code ready**
  - [ ] All PRs merged to main
  - [ ] Final build passing all checks
  - [ ] API built and tested
  - [ ] Frontend built and tested
  - [ ] Mobile app signed and ready
  - [ ] No uncommitted changes

- [ ] **Documentation in place**
  - [ ] Runbook printed or available offline
  - [ ] On-call rotation confirmed
  - [ ] Escalation numbers validated
  - [ ] Customer support briefed

- [ ] **Communication ready**
  - [ ] Status page configured
  - [ ] Customer notification prepared
  - [ ] Slack channels created
  - [ ] Email templates ready

---

## 🚀 Launch Phase (T-0 to T+30 minutes)

### T-15 Minutes: Go/No-Go Decision

- [ ] **All teams confirm ready**
  - Backend: Ready? ______
  - Frontend: Ready? ______
  - Mobile: Ready? ______
  - DevOps: Ready? ______
  - Security: Ready? ______

- [ ] **Final checks**
  - [ ] Database connections verified
  - [ ] API health check passing
  - [ ] Load balancer test traffic working
  - [ ] Monitoring dashboards live
  - [ ] Logs flowing correctly

**GO/NO-GO DECISION:**
- ☐ **GO** - All systems ready
- ☐ **NO-GO** - Hold launch (reason: _______________)

---

### T-0: Launch Start

**LAUNCH STARTED at __________ UTC**

1. **Database Migration** (Backend Lead)
   - [ ] Run: `./migrate_production.sh`
   - [ ] Verify: Check migration status
   - [ ] Time: _____ minutes

2. **Deploy Backend** (DevOps Lead)
   - [ ] Pull latest code
   - [ ] Build Docker image
   - [ ] Push to registry
   - [ ] Update production deployment
   - [ ] Verify: Health check passing
   - [ ] Time: _____ minutes

3. **Deploy Frontend** (Frontend Lead)
   - [ ] Build production bundle
   - [ ] Upload to CDN/S3
   - [ ] Verify: Page loads
   - [ ] Test: API connectivity
   - [ ] Time: _____ minutes

4. **Release Mobile** (Mobile Lead)
   - [ ] iOS: Submit/approve TestFlight
   - [ ] Android: Push to Play Store
   - [ ] Note: Updates can be staged over 24h
   - [ ] Status: _____________________

5. **Switch DNS** (DevOps Lead)
   - [ ] Update DNS records
   - [ ] Verify: DNS propagation (may take 5-15 min)
   - [ ] Time: _____ minutes

---

### T+5 Minutes: Post-Deployment Checks

- [ ] **API responsive**
  - [ ] Health endpoint: GET /health ✓
  - [ ] Response time: < 200ms ✓
  - [ ] Error rate: 0 ✓

- [ ] **Login functional**
  - [ ] Register new user: ✓
  - [ ] Login: ✓
  - [ ] Refresh token: ✓

- [ ] **Reports functional**
  - [ ] Create report: ✓
  - [ ] List reports: ✓
  - [ ] Filter by category: ✓
  - [ ] Filter by location: ✓

- [ ] **Admin dashboard**
  - [ ] Access: ✓
  - [ ] View reports: ✓
  - [ ] Approve report: ✓

- [ ] **Error logging**
  - [ ] Check logs for errors
  - [ ] All errors have context
  - [ ] No critical errors

- [ ] **Database healthy**
  - [ ] Queries responding
  - [ ] Connection pool good
  - [ ] No locked tables

---

### T+15 Minutes: Begin Monitoring

- [ ] **Error rate dashboard**
  - [ ] Target: < 0.5%
  - [ ] Actual: _____% ✓ or ✗

- [ ] **Response time dashboard**
  - [ ] Target: < 200ms (p99)
  - [ ] Actual: _____ms ✓ or ✗

- [ ] **Database performance**
  - [ ] Query times normal
  - [ ] Connection pool healthy
  - [ ] Locks: none

- [ ] **Traffic metrics**
  - [ ] Initial users connecting
  - [ ] Requests/sec: _____
  - [ ] Bandwidth: _____

- [ ] **Logs flowing**
  - [ ] Backend logs: ✓
  - [ ] Frontend errors: ✓
  - [ ] API access logs: ✓

---

### T+30 Minutes: First Milestone

**LAUNCH MILESTONE: T+30 minutes**

**Status:**
- ☐ All systems operational
- ☐ Minor issues (describe: _____________________)
- ☐ Major issues - **INITIATE ROLLBACK** (see Rollback section)

**Metrics:**
- Error Rate: _____% (Target: < 0.5%)
- Response Time (p99): _____ms (Target: < 200ms)
- Users Online: _____
- Reports Submitted: _____

**Decision:**
- ☐ Continue monitoring (no action)
- ☐ Apply hotfix (see issue: _____________________)
- ☐ Rollback (see issue: _____________________)

---

## 📊 Monitoring (T+30 min to T+24 hours)

### Hourly Checks (First 8 Hours)

**Hour 1 (T+1h):**
- [ ] Error rate: _____% (target < 0.5%)
- [ ] Response time: _____ms (target < 200ms)
- [ ] Users: _____
- [ ] Status: ________
- [ ] Action needed: ________________

**Hour 2 (T+2h):**
- [ ] Error rate: _____% (target < 0.5%)
- [ ] Response time: _____ms (target < 200ms)
- [ ] Users: _____
- [ ] Status: ________
- [ ] Action needed: ________________

**Hour 3-8:**
- [ ] Continue hourly checks
- [ ] Note any anomalies
- [ ] Contact leads if issues arise

### 24-Hour Milestone

**LAUNCH DAY: T+24 hours**

- [ ] All systems stable
- [ ] Error rate < 0.5%
- [ ] Response times maintained
- [ ] No data loss
- [ ] No security incidents
- [ ] Team well-rested

**Status: ☐ SUCCESS**

---

## 🆘 Incident Response

### Minor Issues (API works, partial degradation)

1. **Identify issue**
   - Review logs
   - Check metrics
   - Determine impact

2. **Create incident**
   - Slack: Notify #incidents
   - Create page if affecting users

3. **Assign owner**
   - Backend issue → Backend lead
   - Frontend issue → Frontend lead
   - Infrastructure issue → DevOps lead

4. **Resolution**
   - Fix or hotfix (< 30 min target)
   - Test in staging first
   - Deploy with monitored rollout

5. **Communicate**
   - Update status page
   - Notify customers if > 5 min
   - Post-mortem after launch

### Major Issues (API down or data at risk)

1. **Declare incident**
   - Activate incident commander
   - Notify all team leads
   - Begin incident Slack channel

2. **Assess**
   - What's broken?
   - How many users affected?
   - Is data at risk?
   - Can we fix or must we rollback?

3. **Communicate**
   - Status page: MAJOR INCIDENT
   - Email customers
   - Call stakeholders (if requested)

4. **Take action: FIX**
   - If fixable in < 15 minutes
   - Test fix thoroughly
   - Deploy with monitoring
   - Verify resolution

5. **Take action: ROLLBACK** (if fix not ready)
   - See Rollback Procedure (below)
   - Restore from pre-launch backup
   - Communicate with users

6. **Post-Incident**
   - Stand down incident response
   - Schedule post-mortem within 24h
   - Identify root cause
   - Create action items

---

## 🔄 Rollback Procedure

**ONLY execute if major issues prevent normal operation**

### Rollback Steps

1. **Declare rollback decision**
   - Incident Commander decision
   - Notify all team leads
   - Document reason

2. **Database rollback**
   ```bash
   # Backend Lead executes
   ./rollback_migration.sh
   # Verify: Tables restored
   # Check: Data integrity
   ```

3. **Backend rollback**
   ```bash
   # DevOps Lead executes
   docker service update --image <PREVIOUS_STABLE_BUILD> api
   # Verify: Health check passing
   ```

4. **Frontend rollback**
   ```bash
   # Frontend Lead executes
   # Restore previous version from CDN
   # Verify: Page loads and works
   ```

5. **DNS rollback**
   ```bash
   # DevOps Lead executes
   # Point to backup/fallback infrastructure
   # Verify: Users can access
   ```

6. **Verify restoration**
   - [ ] Login works
   - [ ] Reports work
   - [ ] Admin dashboard works
   - [ ] No data loss
   - [ ] Error rate normal

7. **Communicate**
   - [ ] Update status page: "Issue resolved, investigating"
   - [ ] Email customers: "Service restored, investigating"
   - [ ] Post-mortem scheduled
   - [ ] Root cause analysis underway

**Rollback Estimated Time: 15-30 minutes**

---

## 👥 Team Assignments

### Role Assignments

| Role | Person | Phone | Email |
|------|--------|-------|-------|
| **Launch Captain** | ____________ | __________ | ____________ |
| **Incident Commander** | ____________ | __________ | ____________ |
| **Backend Lead** | ____________ | __________ | ____________ |
| **Frontend Lead** | ____________ | __________ | ____________ |
| **Mobile Lead** | ____________ | __________ | ____________ |
| **DevOps Lead** | ____________ | __________ | ____________ |
| **Security Lead** | ____________ | __________ | ____________ |
| **Support Lead** | ____________ | __________ | ____________ |

### Escalation Path

1. **First Responder** (on-call engineer) → Issue assessment
2. **Team Lead** (Backend/Frontend/DevOps) → Takes action
3. **Incident Commander** (CTO/Lead Engineer) → Major decisions
4. **VP/CEO** (executive) → Only if service remains down > 30 min

---

## 📱 Communication Channels

### Channels
- **#viralvine-launch**: Main launch channel
- **#incidents**: Issue tracking
- **#status-updates**: User-facing updates
- **@here launches** or **@channel-on-call**: Critical alerts

### External Communication
- Status Page: status.viralvine.app
- Customer Email: support@viralvine.app
- Twitter/Social: @ViralVineApp (if needed)

---

## ✅ Sign-Offs

### Pre-Launch Sign-Offs

- [ ] **CTO/Tech Lead**: "Systems ready for launch"
  - Signature: __________________ Date: ______

- [ ] **DevOps Lead**: "Infrastructure ready"
  - Signature: __________________ Date: ______

- [ ] **Security Lead**: "Security systems ready"
  - Signature: __________________ Date: ______

- [ ] **VP Product**: "Business ready"
  - Signature: __________________ Date: ______

---

## 📋 Post-Launch (T+24h to T+7d)

### Day 2 Standup (T+24h)
- [ ] System still healthy
- [ ] User adoption metrics
- [ ] Issues encountered
- [ ] Next steps

### Day 3-7 Monitoring
- [ ] Continue hourly metric checks
- [ ] Reduce on-call overhead after 72 hours
- [ ] Schedule post-mortems for any incidents
- [ ] Plan Phase 2 features

### Week 2 Review
- [ ] Full retrospective
- [ ] Success metrics achieved?
- [ ] Customer feedback review
- [ ] Next milestone planning

---

## 🚨 Emergency Contacts

**For immediate escalation:**

```
CTO/Tech Lead: _________________ Cell: _________________
VP Product: _________________ Cell: _________________
CEO: _________________ Cell: _________________

On-Call Rotation: https://[internal-wiki]/on-call
```

---

## 📝 Notes & Updates

**Launch Notes (fill during launch):**

```
T+0:   ___________________________________________________________________
T+5:   ___________________________________________________________________
T+15:  ___________________________________________________________________
T+30:  ___________________________________________________________________
T+60:  ___________________________________________________________________
T+120: ___________________________________________________________________
T+24h: ___________________________________________________________________

Issues Encountered:
1. ____________________________________________________________________
2. ____________________________________________________________________

Lessons Learned:
1. ____________________________________________________________________
2. ____________________________________________________________________
```

---

**Document prepared by:** Engineering Lead  
**Last updated:** March 13, 2026  
**Next review:** After successful launch

**Status:** ✅ Ready for use  
**Approval:** Awaiting launch confirmation

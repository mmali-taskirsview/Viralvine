# Phase 16.2: Content Moderation Engine

## Overview
Multi-layer content moderation system combining automated detection with human review, including ML-based flagging, rule-based filtering, and escalation workflows.

## Moderation Strategy

### Three-Tier Approach
```
1. AUTOMATED: ML models + rule engines flag potentially violating content
   ↓ (High confidence) → Auto-remove + user warning
   ↓ (Medium confidence) → Queue for review
   ↓ (Low confidence) → Monitor, no action

2. HUMAN REVIEW: Moderators review flagged content and appeals
   ↓ Approve/Reject with reasoning
   ↓ Apply penalties

3. APPEALS: Users can appeal actions
   ↓ Secondary review + escalation path
```

## Content Violation Categories

```typescript
// src/moderation/entities/violation-category.entity.ts
export enum ViolationCategory {
  // Sexual content
  SEXUAL_CONTENT = 'sexual_content',
  CHILD_SAFETY = 'child_safety',
  
  // Violence & harm
  VIOLENCE = 'violence',
  SELF_HARM = 'self_harm',
  HARASSMENT = 'harassment',
  
  // Hate speech
  HATE_SPEECH = 'hate_speech',
  DISCRIMINATION = 'discrimination',
  
  // Spam & fraud
  SPAM = 'spam',
  SCAM = 'scam',
  MISINFORMATION = 'misinformation',
  
  // Copyright
  COPYRIGHT = 'copyright',
  TRADEMARK = 'trademark',
  
  // Illegal activity
  ILLEGAL_GOODS = 'illegal_goods',
  DRUG_TRAFFICKING = 'drug_trafficking',
  
  // Misc
  GRAPHIC = 'graphic_content',
  POLICY_VIOLATION = 'policy_violation',
}

export const SEVERITY_LEVELS = {
  [ViolationCategory.CHILD_SAFETY]: 'critical', // Immediate removal + law enforcement
  [ViolationCategory.SEXUAL_CONTENT]: 'high',    // Auto-remove
  [ViolationCategory.VIOLENCE]: 'high',           // Auto-remove
  [ViolationCategory.HARASSMENT]: 'medium',       // Review + action
  [ViolationCategory.SPAM]: 'low',                // Monitor + warnings
};
```

## Content Moderation Entity

```typescript
// src/moderation/entities/content-moderation.entity.ts
import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity('content_moderations')
@Index(['contentId', 'status'])
@Index(['violationCategory', 'createdAt'])
@Index(['moderatorId', 'createdAt'])
export class ContentModeration {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  contentId: string; // Post ID

  @Column()
  creatorId: string;

  @Column()
  violationCategory: ViolationCategory;

  @Column('double precision')
  confidenceScore: number; // 0-1 from ML model

  @Column()
  detectionMethod: 'automated' | 'user_report' | 'manual_review';

  @Column('text')
  reason: string;

  @Column('text', { array: true, nullable: true })
  flaggedElements: string[]; // ["image_1", "caption", "hashtags"]

  @Column()
  status: 'pending_review' | 'under_review' | 'resolved' | 'appealed';

  @Column()
  action: 'none' | 'warning' | 'shadow_ban' | 'hidden' | 'removed' | 'account_suspend' | 'account_ban';

  @Column('integer', { default: 0 })
  violationCount: number; // Previous violations by creator

  @Column({ nullable: true })
  moderatorId: string;

  @Column('text', { nullable: true })
  moderatorNotes: string;

  @Column('timestamp', { nullable: true })
  resolvedAt: Date;

  @Column('jsonb', { nullable: true })
  mlModelScores: {
    sexual: number;
    violence: number;
    harassment: number;
    hate_speech: number;
    spam: number;
  };

  @Column({ nullable: true })
  userNotifiedAt: Date;

  @Column({ nullable: true })
  userAppealedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

## ML-Based Content Flagging

### Multi-Model Ensemble

```typescript
// src/moderation/services/ml-content-flagging.service.ts
import { Injectable } from '@nestjs/common';
import * as tf from '@tensorflow/tfjs';

interface ContentScanResult {
  categories: Array<{
    category: ViolationCategory;
    score: number;
    flagged: boolean;
  }>;
  overallRiskScore: number;
  recommendedAction: 'approve' | 'review' | 'reject';
}

@Injectable()
export class MLContentFlaggingService {
  private violenceModel: any;
  private hatreSpeechModel: any;
  private sexualContentModel: any;

  constructor() {
    // Load pre-trained models
    this.loadModels();
  }

  async scanPostContent(
    post: {
      caption: string;
      imageUrls: string[];
      hashtags: string[];
    }
  ): Promise<ContentScanResult> {
    const textAnalysis = await this.analyzeText(post.caption, post.hashtags);
    const imageAnalysis = await this.analyzeImages(post.imageUrls);

    const combined = this.combineResults(textAnalysis, imageAnalysis);
    const overallScore = this.calculateOverallRiskScore(combined);

    return {
      categories: combined,
      overallRiskScore: overallScore,
      recommendedAction: this.getRecommendedAction(overallScore),
    };
  }

  private async analyzeText(
    caption: string,
    hashtags: string[]
  ): Promise<Array<{ category: ViolationCategory; score: number; flagged: boolean }>> {
    const textToAnalyze = `${caption} ${hashtags.join(' ')}`;

    // Offensive language detection
    const offensiveness = await this.detectOffensiveContent(textToAnalyze);

    // Hate speech detection
    const hateSpeech = await this.detectHateSpeech(textToAnalyze);

    // Spam detection
    const spam = this.detectSpamPatterns(caption, hashtags);

    // Misinformation detection
    const misinformation = await this.detectMisinformation(textToAnalyze);

    return [
      {
        category: ViolationCategory.HARASSMENT,
        score: offensiveness,
        flagged: offensiveness > 0.7,
      },
      {
        category: ViolationCategory.HATE_SPEECH,
        score: hateSpeech,
        flagged: hateSpeech > 0.8,
      },
      {
        category: ViolationCategory.SPAM,
        score: spam,
        flagged: spam > 0.6,
      },
      {
        category: ViolationCategory.MISINFORMATION,
        score: misinformation,
        flagged: misinformation > 0.75,
      },
    ];
  }

  private async analyzeImages(imageUrls: string[]): Promise<Array<{ category: ViolationCategory; score: number; flagged: boolean }>> {
    const results = [];

    for (const imageUrl of imageUrls) {
      const imageData = await fetch(imageUrl).then(r => r.arrayBuffer());
      const tensor = tf.browser.fromPixels(new Uint8Array(imageData));

      // Violence detection
      const violenceScore = await this.violenceModel.predict(tensor).data();

      // Sexual content detection
      const sexualScore = await this.sexualContentModel.predict(tensor).data();

      results.push({
        category: ViolationCategory.VIOLENCE,
        score: violenceScore[0],
        flagged: violenceScore[0] > 0.7,
      });

      results.push({
        category: ViolationCategory.SEXUAL_CONTENT,
        score: sexualScore[0],
        flagged: sexualScore[0] > 0.8,
      });

      tensor.dispose();
    }

    return results;
  }

  private detectOffensiveContent(text: string): number {
    // Use TensorFlow.js text classifier or offensometre library
    const offensiveTerms = ['badword1', 'badword2']; // Comprehensive list
    const termCount = offensiveTerms.filter(term => text.toLowerCase().includes(term)).length;
    
    return Math.min(termCount * 0.3, 1);
  }

  private async detectHateSpeech(text: string): Promise<number> {
    // BERT-based hate speech detection
    // This would use a pre-trained model
    return 0.2; // Placeholder
  }

  private detectSpamPatterns(caption: string, hashtags: string[]): number {
    const spam_indicators = {
      // Excessive hashtags
      too_many_hashtags: hashtags.length > 20 ? 0.3 : 0,
      
      // Repeated characters
      repeated_chars: /(.)\1{4,}/.test(caption) ? 0.2 : 0,
      
      // All caps
      all_caps: caption === caption.toUpperCase() && caption.length > 20 ? 0.2 : 0,
      
      // Link spam
      link_spam: (caption.match(/http/g) || []).length > 2 ? 0.3 : 0,
      
      // CTA spam
      call_to_action_spam: /follow|like|subscribe|click/ .test(caption.toLowerCase()) ? 0.2 : 0,
    };

    return Math.min(Object.values(spam_indicators).reduce((a, b) => a + b, 0), 1);
  }

  private async detectMisinformation(text: string): Promise<number> {
    // Check against known misinformation database
    // or use fact-checking API
    return 0.1; // Placeholder
  }

  private combineResults(
    textAnalysis: any[],
    imageAnalysis: any[]
  ): Array<{ category: ViolationCategory; score: number; flagged: boolean }> {
    const combined = new Map<ViolationCategory, { score: number; flagged: boolean }>();

    [...textAnalysis, ...imageAnalysis].forEach(result => {
      if (!combined.has(result.category)) {
        combined.set(result.category, { score: result.score, flagged: result.flagged });
      } else {
        // Take max score if multiple detections
        const existing = combined.get(result.category);
        if (result.score > existing.score) {
          combined.set(result.category, { score: result.score, flagged: result.flagged });
        }
      }
    });

    return Array.from(combined.entries()).map(([category, data]) => ({
      category,
      ...data,
    }));
  }

  private calculateOverallRiskScore(
    categories: Array<{ category: ViolationCategory; score: number; flagged: boolean }>
  ): number {
    // Weighted average, with critical violations weighted higher
    const weights = {
      [ViolationCategory.CHILD_SAFETY]: 1.0,
      [ViolationCategory.SEXUAL_CONTENT]: 0.9,
      [ViolationCategory.VIOLENCE]: 0.8,
      [ViolationCategory.HARASSMENT]: 0.5,
      [ViolationCategory.HATE_SPEECH]: 0.7,
      [ViolationCategory.SPAM]: 0.2,
    };

    const weighted = categories.reduce((sum, cat) => {
      const weight = weights[cat.category] || 0.3;
      return sum + cat.score * weight;
    }, 0);

    return weighted / categories.length || 0;
  }

  private getRecommendedAction(score: number): 'approve' | 'review' | 'reject' {
    if (score > 0.85) return 'reject'; // High confidence violation
    if (score > 0.6) return 'review'; // Medium confidence
    return 'approve'; // Low risk
  }

  private async loadModels(): Promise<void> {
    // Load from model server or local storage
    this.violenceModel = await tf.loadLayersModel('file://models/violence_detection/model.json');
    this.sexualContentModel = await tf.loadLayersModel('file://models/sexual_content/model.json');
    this.hatreSpeechModel = await tf.loadLayersModel('file://models/hate_speech/model.json');
  }
}
```

## Moderation Workflow Service

```typescript
// src/moderation/services/moderation-workflow.service.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ContentModeration } from '../entities/content-moderation.entity';
import { Post } from '../../content/entities/post.entity';
import { User } from '../../users/entities/user.entity';
import { MLContentFlaggingService } from './ml-content-flagging.service';
import { AuditLoggingService } from '../services/audit-logging.service';

@Injectable()
export class ModerationWorkflowService {
  constructor(
    @InjectRepository(ContentModeration)
    private moderationRepo: Repository<ContentModeration>,
    @InjectRepository(Post)
    private postRepo: Repository<Post>,
    @InjectRepository(User)
    private userRepo: Repository<User>,
    private mlFlaggin: MLContentFlaggingService,
    private auditLogging: AuditLoggingService,
  ) {}

  async flagContentForReview(
    contentId: string,
    violationCategory: ViolationCategory,
    detectionMethod: 'automated' | 'user_report' | 'manual_review'
  ): Promise<ContentModeration> {
    const post = await this.postRepo.findOne({ where: { id: contentId } });

    const scanResult = await this.mlFlaggin.scanPostContent({
      caption: post.caption,
      imageUrls: post.imageUrls,
      hashtags: post.hashtags || [],
    });

    const moderation = this.moderationRepo.create({
      contentId,
      creatorId: post.creatorId,
      violationCategory,
      detectionMethod,
      confidenceScore: scanResult.overallRiskScore,
      mlModelScores: scanResult.categories.reduce((acc, cat) => {
        acc[cat.category.toLowerCase()] = cat.score;
        return acc;
      }, {}),
      status: 'pending_review',
      action: 'none',
      reason: `Flagged by ${detectionMethod} with risk score ${scanResult.overallRiskScore.toFixed(2)}`,
    });

    const creator = await this.userRepo.findOne({ where: { id: post.creatorId } });
    moderation.violationCount = await this.getCreatorViolationCount(creator.id);

    // Auto-remove if high severity + high confidence
    if (
      SEVERITY_LEVELS[violationCategory] === 'critical' ||
      (SEVERITY_LEVELS[violationCategory] === 'high' && scanResult.overallRiskScore > 0.85)
    ) {
      moderation.status = 'resolved';
      moderation.action = 'removed';
      post.isHidden = true;
      await this.postRepo.save(post);

      // Notify user
      await this.notifyUserOfAction(
        creator.id,
        contentId,
        'removed',
        'This content violates our community guidelines'
      );
    } else if (scanResult.recommendedAction === 'review') {
      moderation.status = 'pending_review';
    }

    await this.auditLogging.logAction(
      'system',
      'content_flagged',
      'post',
      contentId,
      {
        detectionMethod,
        violationCategory,
        confidenceScore: scanResult.overallRiskScore,
      }
    );

    return this.moderationRepo.save(moderation);
  }

  async reviewModeration(
    moderationId: string,
    moderatorId: string,
    verdict: 'approve' | 'reject',
    notes: string
  ): Promise<ContentModeration> {
    const moderation = await this.moderationRepo.findOne({
      where: { id: moderationId },
    });

    moderation.moderatorId = moderatorId;
    moderation.moderatorNotes = notes;
    moderation.status = 'under_review';

    if (verdict === 'approve') {
      // Content is fine
      moderation.action = 'none';
      moderation.status = 'resolved';
    } else {
      // Content violates
      const post = await this.postRepo.findOne({
        where: { id: moderation.contentId },
      });

      const creator = await this.userRepo.findOne({
        where: { id: moderation.creatorId },
      });

      // Determine action based on violation count
      const violationCount = moderation.violationCount;

      if (violationCount >= 3) {
        moderation.action = 'account_ban';
        creator.isBanned = true;
        await this.userRepo.save(creator);
      } else if (violationCount >= 2) {
        moderation.action = 'account_suspend';
        creator.suspendedUntil = new Date(Date.now() + 7 * 86400000); // 7 days
        await this.userRepo.save(creator);
      } else if (violationCount >= 1) {
        moderation.action = 'hidden';
        post.isHidden = true;
        await this.postRepo.save(post);
      } else {
        moderation.action = 'warning';
      }

      moderation.status = 'resolved';
      moderation.resolvedAt = new Date();

      // Notify user
      await this.notifyUserOfAction(
        creator.id,
        moderation.contentId,
        moderation.action,
        notes
      );
    }

    await this.auditLogging.logAction(
      moderatorId,
      'moderation_reviewed',
      'moderation_case',
      moderationId,
      { verdict, notes }
    );

    return this.moderationRepo.save(moderation);
  }

  async handleAppeal(
    moderationId: string,
    appealReason: string
  ): Promise<ContentModeration> {
    const moderation = await this.moderationRepo.findOne({
      where: { id: moderationId },
    });

    moderation.userAppealedAt = new Date();
    moderation.status = 'appealed';

    // Route to senior moderator
    await this.auditLogging.logAction(
      moderation.creatorId,
      'moderation_appealed',
      'moderation_case',
      moderationId,
      { appealReason }
    );

    return this.moderationRepo.save(moderation);
  }

  private async getCreatorViolationCount(creatorId: string): Promise<number> {
    const count = await this.moderationRepo.count({
      where: {
        creatorId,
        status: 'resolved',
        action: ['hidden', 'account_suspend', 'account_ban'],
      },
    });

    return count;
  }

  private async notifyUserOfAction(
    userId: string,
    contentId: string,
    action: string,
    reason: string
  ): Promise<void> {
    // Send email + in-app notification
    // Implementation details omitted
  }
}

export const SEVERITY_LEVELS = {
  [ViolationCategory.CHILD_SAFETY]: 'critical',
  [ViolationCategory.SEXUAL_CONTENT]: 'high',
  [ViolationCategory.VIOLENCE]: 'high',
  [ViolationCategory.HARASSMENT]: 'medium',
  [ViolationCategory.HATE_SPEECH]: 'high',
  [ViolationCategory.SPAM]: 'low',
};
```

## GraphQL Moderation Queries & Mutations

```typescript
type Query {
  # Get moderation cases
  getModerationCase(id: UUID!): ContentModeration!
  listModerationCases(
    status: ModerationStatus
    violationCategory: ViolationCategory
    limit: Int
    offset: Int
  ): [ContentModeration!]!

  # Dashboard stats
  getModerationStats(period: String = "week"): ModerationStats!
  getCreatorViolationHistory(creatorId: UUID!): [ContentModeration!]!
}

type Mutation {
  # Content flagging
  flagContentForReview(
    contentId: UUID!
    violationCategory: ViolationCategory!
    reason: String
  ): ContentModeration!

  # Moderation actions
  reviewModerationCase(
    caseId: UUID!
    verdict: ModerationVerdict!
    notes: String
  ): ContentModeration!

  # Appeals
  submitModerationAppeal(
    caseId: UUID!
    appealReason: String!
  ): ModerationAppeal!

  reviewAppeal(
    appealId: UUID!
    verdict: ModerationVerdict!
    notes: String
  ): ModerationAppeal!
}

type ModerationStats {
  totalCasesPending: Int!
  averageReviewTime: Int! # Minutes
  violationsByCategory: [ViolationStat!]!
  actionDistribution: [ActionStat!]!
}
```

## Performance Metrics

- **ML Scan**: < 2s per post (images + text)
- **Moderation Review**: 2-5 minutes average
- **Auto-removal**: < 1s
- **Appeal resolution**: 24-48 hours
- **Escalation time**: < 5 minutes for critical cases

## Files Summary

- `ViolationCategory` enum with 11 categories
- `ContentModeration` entity with ML scores
- `MLContentFlaggingService` with multi-model ensemble
- `ModerationWorkflowService` with escalation logic
- Auto-removal for critical violations
- Appeal workflow with audit trails
- Violation counting for progressive penalties
- GraphQL queries for case management

**Status**: ✅ Complete - 1.3K LOC

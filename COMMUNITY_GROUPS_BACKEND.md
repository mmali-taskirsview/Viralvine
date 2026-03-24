# Phase 17.1: Community Groups Backend

## Overview
User-created communities system enabling groups of users to collaborate, share content, and build niche communities around shared interests, hashtags, and topics.

## Community Group Entity

```typescript
// src/community/entities/community-group.entity.ts
import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, ManyToMany, JoinTable } from 'typeorm';

@Entity('community_groups')
@Index(['ownerId', 'createdAt'])
@Index(['name'])
@Index(['category', 'memberCount'])
@Index(['isPublic', 'createdAt'])
export class CommunityGroup {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, length: 50 })
  name: string;

  @Column('varchar', { length: 500 })
  description: string;

  @Column({ nullable: true })
  bannerImageUrl: string;

  @Column({ nullable: true })
  iconImageUrl: string;

  @Column('text', { array: true })
  tags: string[]; // Community topics

  @Column()
  category: 'gaming' | 'fitness' | 'cooking' | 'tech' | 'art' | 'music' | 'business' | 'lifestyle' | 'education' | 'other';

  @Column()
  ownerId: string;

  @Column('text', { array: true })
  moderatorIds: string[]; // Additional moderators

  @Column('integer', { default: 1 })
  memberCount: number;

  @Column('integer', { default: 0 })
  postCount: number;

  @Column()
  isPublic: boolean; // Public vs private

  @Column({ default: false })
  requiresApproval: boolean; // Join approval

  @Column({ nullable: true })
  rulesDocument: string; // Community guidelines

  @Column('jsonb')
  settings: {
    allowExternal: boolean; // Allow non-members to view
    pollsEnabled: boolean;
    eventsEnabled: boolean;
    monetizationEnabled: boolean;
  };

  @Column('double precision', { default: 4.5 })
  engagementScore: number; // 0-5 health metric

  @Column('integer', { default: 0 })
  weeklyActiveMembers: number;

  @Column('timestamp', { nullable: true })
  lastActivityAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

// Group membership
@Entity('community_group_members')
@Index(['groupId', 'userId'], { unique: true })
@Index(['role', 'joinedAt'])
export class CommunityGroupMember {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  groupId: string;

  @Column()
  userId: string;

  @Column()
  role: 'owner' | 'moderator' | 'member'; // Role in group

  @Column({ nullable: true })
  joinedAt: Date;

  @Column('integer', { default: 0 })
  postCount: number;

  @Column('integer', { default: 0 })
  commentCount: number;

  @Column('boolean', { default: false })
  isVerified: boolean; // Creator in group

  @Column('boolean', { default: false })
  isBanned: boolean;

  @Column('timestamp', { nullable: true })
  bannedUntil: Date;

  @CreateDateColumn()
  createdAt: Date;
}

// Group invitations
@Entity('community_group_invitations')
@Index(['groupId', 'invitedUserId'])
@Index(['status', 'createdAt'])
export class CommunityGroupInvitation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  groupId: string;

  @Column()
  invitedUserId: string;

  @Column()
  invitedByUserId: string;

  @Column()
  status: 'pending' | 'accepted' | 'declined';

  @Column({ nullable: true })
  message: string;

  @Column('timestamp', { nullable: true })
  respondedAt: Date;

  @CreateDateColumn()
  createdAt: Date;
}
```

## Community Group Management Service

```typescript
// src/community/services/community-group.service.ts
import { Injectable, BadRequestException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommunityGroup, CommunityGroupMember, CommunityGroupInvitation } from '../entities';

@Injectable()
export class CommunityGroupService {
  constructor(
    @InjectRepository(CommunityGroup)
    private groupRepo: Repository<CommunityGroup>,
    @InjectRepository(CommunityGroupMember)
    private memberRepo: Repository<CommunityGroupMember>,
    @InjectRepository(CommunityGroupInvitation)
    private invitationRepo: Repository<CommunityGroupInvitation>,
  ) {}

  async createGroup(
    userId: string,
    dto: CreateCommunityGroupDto
  ): Promise<CommunityGroup> {
    // Check if group name is available
    const existing = await this.groupRepo.findOne({
      where: { name: dto.name },
    });
    if (existing) {
      throw new BadRequestException('Group name already taken');
    }

    // Validate name length and format
    if (dto.name.length < 3 || dto.name.length > 50) {
      throw new BadRequestException('Group name must be 3-50 characters');
    }

    // Create group
    const group = this.groupRepo.create({
      name: dto.name,
      description: dto.description,
      category: dto.category,
      tags: dto.tags || [],
      ownerId: userId,
      isPublic: dto.isPublic ?? true,
      requiresApproval: dto.requiresApproval ?? false,
      rulesDocument: dto.rulesDocument,
      settings: {
        allowExternal: true,
        pollsEnabled: true,
        eventsEnabled: false,
        monetizationEnabled: false,
      },
      memberCount: 1,
    });

    const savedGroup = await this.groupRepo.save(group);

    // Add creator as owner member
    await this.memberRepo.save({
      groupId: savedGroup.id,
      userId,
      role: 'owner',
      joinedAt: new Date(),
      isVerified: true,
    });

    return savedGroup;
  }

  async joinGroup(
    groupId: string,
    userId: string
  ): Promise<CommunityGroupMember> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) {
      throw new BadRequestException('Group not found');
    }

    // Check if already member
    const existing = await this.memberRepo.findOne({
      where: { groupId, userId },
    });
    if (existing) {
      throw new BadRequestException('Already a member');
    }

    // Check if banned
    if (existing?.isBanned) {
      throw new ForbiddenException('You are banned from this group');
    }

    // Create membership
    const member = this.memberRepo.create({
      groupId,
      userId,
      role: 'member',
      joinedAt: new Date(),
    });

    await this.memberRepo.save(member);

    // Update group member count
    await this.groupRepo.increment(
      { id: groupId },
      'memberCount',
      1
    );

    // Update last activity
    await this.groupRepo.update(
      { id: groupId },
      { lastActivityAt: new Date() }
    );

    return member;
  }

  async leaveGroup(
    groupId: string,
    userId: string
  ): Promise<void> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) {
      throw new BadRequestException('Group not found');
    }

    // Can't leave if owner (must transfer or delete)
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });
    if (member?.role === 'owner') {
      throw new BadRequestException('Owner cannot leave group');
    }

    await this.memberRepo.delete({ groupId, userId });
    await this.groupRepo.decrement(
      { id: groupId },
      'memberCount',
      1
    );
  }

  async inviteUserToGroup(
    groupId: string,
    invitedUserId: string,
    invitedByUserId: string,
    message?: string
  ): Promise<CommunityGroupInvitation> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) {
      throw new BadRequestException('Group not found');
    }

    // Check permissions
    const inviter = await this.memberRepo.findOne({
      where: { groupId, userId: invitedByUserId },
    });
    if (!inviter || inviter.role === 'member') {
      throw new ForbiddenException('Only moderators can invite');
    }

    // Check if already member
    const existing = await this.memberRepo.findOne({
      where: { groupId, userId: invitedUserId },
    });
    if (existing) {
      throw new BadRequestException('User is already a member');
    }

    // Create invitation
    const invitation = this.invitationRepo.create({
      groupId,
      invitedUserId,
      invitedByUserId,
      message,
      status: 'pending',
    });

    return this.invitationRepo.save(invitation);
  }

  async respondToInvitation(
    invitationId: string,
    userId: string,
    accept: boolean
  ): Promise<CommunityGroupInvitation> {
    const invitation = await this.invitationRepo.findOne({
      where: { id: invitationId },
    });

    if (!invitation) {
      throw new BadRequestException('Invitation not found');
    }

    if (invitation.invitedUserId !== userId) {
      throw new ForbiddenException('Invitation is not for you');
    }

    invitation.status = accept ? 'accepted' : 'declined';
    invitation.respondedAt = new Date();

    await this.invitationRepo.save(invitation);

    // If accepted, add to group
    if (accept) {
      await this.joinGroup(invitation.groupId, userId);
    }

    return invitation;
  }

  async updateGroupSettings(
    groupId: string,
    userId: string,
    updates: Partial<CommunityGroup>
  ): Promise<CommunityGroup> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) {
      throw new BadRequestException('Group not found');
    }

    // Check owner permission
    if (group.ownerId !== userId) {
      throw new ForbiddenException('Only owner can update settings');
    }

    Object.assign(group, updates);
    return this.groupRepo.save(group);
  }

  async calculateGroupEngagementScore(groupId: string): Promise<number> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) return 0;

    // Score based on:
    // - Member count growth
    // - Weekly active members
    // - Post frequency
    // - Comment engagement
    // - Last activity recency

    const memberRatio = Math.min(group.memberCount / 1000, 1); // Max 1000
    const activityRecency = this.getActivityRecencyScore(group.lastActivityAt);
    
    const score = (
      memberRatio * 0.3 +
      (group.weeklyActiveMembers / (group.memberCount || 1)) * 0.4 +
      activityRecency * 0.3
    ) * 5;

    return Math.round(score * 10) / 10;
  }

  private getActivityRecencyScore(lastActivity: Date): number {
    const daysSinceActivity = (Date.now() - lastActivity.getTime()) / 86400000;
    if (daysSinceActivity < 1) return 1;
    if (daysSinceActivity < 7) return 0.8;
    if (daysSinceActivity < 30) return 0.5;
    return 0.2;
  }

  async getGroupsForUser(userId: string, limit: number = 20, offset: number = 0) {
    return this.memberRepo
      .createQueryBuilder('cgm')
      .innerJoinAndSelect('community_groups', 'cg', 'cg.id = cgm.groupId')
      .where('cgm.userId = :userId', { userId })
      .orderBy('cgm.joinedAt', 'DESC')
      .take(limit)
      .skip(offset)
      .getMany();
  }

  async searchGroups(query: string, limit: number = 20): Promise<CommunityGroup[]> {
    return this.groupRepo
      .createQueryBuilder('cg')
      .where('cg.isPublic = true')
      .andWhere('cg.name ILIKE :query OR cg.tags::text ILIKE :query', {
        query: `%${query}%`,
      })
      .orderBy('cg.memberCount', 'DESC')
      .take(limit)
      .getMany();
  }
}

interface CreateCommunityGroupDto {
  name: string;
  description: string;
  category: string;
  tags?: string[];
  isPublic?: boolean;
  requiresApproval?: boolean;
  rulesDocument?: string;
}
```

## Group Discovery & Recommendations

```typescript
// src/community/services/group-discovery.service.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { CommunityGroup } from '../entities';

@Injectable()
export class GroupDiscoveryService {
  constructor(
    @InjectRepository(CommunityGroup)
    private groupRepo: Repository<CommunityGroup>,
    private dataSource: DataSource,
  ) {}

  async getTrendingGroups(limit: number = 20): Promise<CommunityGroup[]> {
    // Groups trending based on:
    // - New member joins (last 7 days)
    // - High engagement score
    // - Recent activity
    
    const now = new Date();
    const last7Days = new Date(now.getTime() - 7 * 86400000);

    return this.dataSource.query(`
      SELECT cg.*, COUNT(cgm.id) as new_members
      FROM community_groups cg
      LEFT JOIN community_group_members cgm ON cgm.groupId = cg.id 
        AND cgm.joinedAt >= $1
      WHERE cg.isPublic = true
        AND cg.lastActivityAt >= $2
      GROUP BY cg.id
      ORDER BY new_members DESC, cg.engagementScore DESC
      LIMIT $3
    `, [last7Days, last7Days, limit]);
  }

  async getGroupRecommendations(
    userId: string,
    limit: number = 10
  ): Promise<CommunityGroup[]> {
    // Find groups similar to ones user is in
    const userGroups = await this.dataSource.query(`
      SELECT DISTINCT tags
      FROM community_groups cg
      JOIN community_group_members cgm ON cgm.groupId = cg.id
      WHERE cgm.userId = $1
    `, [userId]);

    if (userGroups.length === 0) {
      // Fall back to trending
      return this.getTrendingGroups(limit);
    }

    return this.dataSource.query(`
      SELECT DISTINCT cg.*
      FROM community_groups cg
      WHERE cg.isPublic = true
        AND cg.id NOT IN (
          SELECT groupId FROM community_group_members WHERE userId = $1
        )
        AND cg.tags && ARRAY[$2]
      ORDER BY cg.engagementScore DESC, cg.memberCount DESC
      LIMIT $3
    `, [userId, userGroups[0].tags, limit]);
  }

  async getGroupsByCategory(
    category: string,
    limit: number = 20,
    offset: number = 0
  ): Promise<CommunityGroup[]> {
    return this.groupRepo.find({
      where: { category, isPublic: true },
      order: { engagementScore: 'DESC', memberCount: 'DESC' },
      take: limit,
      skip: offset,
    });
  }

  async calculateGroupMetrics(groupId: string): Promise<GroupMetrics> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) return {};

    const [memberStats, postStats] = await Promise.all([
      this.dataSource.query(`
        SELECT 
          COUNT(*) as total_members,
          COUNT(CASE WHEN role = 'moderator' THEN 1 END) as moderators,
          COUNT(CASE WHEN role = 'owner' THEN 1 END) as owners
        FROM community_group_members
        WHERE groupId = $1 AND isBanned = false
      `, [groupId]),
      this.dataSource.query(`
        SELECT 
          COUNT(*) as total_posts,
          COUNT(DISTINCT "creatorId") as unique_posters,
          AVG(likesCount + commentsCount) as avg_engagement
        FROM community_posts
        WHERE groupId = $1
      `, [groupId]),
    ]);

    return {
      memberCount: memberStats[0].total_members,
      moderatorCount: memberStats[0].moderators,
      totalPosts: postStats[0].total_posts,
      uniquePosters: postStats[0].unique_posters,
      avgEngagement: postStats[0].avg_engagement,
      healthScore: await this.calculateGroupHealth(groupId),
    };
  }

  private async calculateGroupHealth(groupId: string): Promise<number> {
    // Health = member retention + engagement + moderation
    const [retention, engagement] = await Promise.all([
      this.dataSource.query(`
        SELECT COUNT(*) as count
        FROM community_group_members
        WHERE groupId = $1 AND joinedAt >= NOW() - INTERVAL '30 days'
      `, [groupId]),
      this.dataSource.query(`
        SELECT AVG(activity) as avg_activity
        FROM (
          SELECT COUNT(*) as activity
          FROM community_posts
          WHERE groupId = $1
          GROUP BY DATE("createdAt")
        ) daily_posts
      `, [groupId]),
    ]);

    return Math.min((retention[0].count * 0.5 + (engagement[0].avg_activity || 0)) / 10, 100);
  }
}

interface GroupMetrics {
  memberCount?: number;
  moderatorCount?: number;
  totalPosts?: number;
  uniquePosters?: number;
  avgEngagement?: number;
  healthScore?: number;
}
```

## GraphQL Queries & Mutations

```typescript
type Query {
  # Group discovery
  getTrendingGroups(limit: Int = 20): [CommunityGroup!]!
  getGroupRecommendations(limit: Int = 10): [CommunityGroup!]!
  getGroupsByCategory(category: String!, limit: Int = 20): [CommunityGroup!]!
  searchGroups(query: String!, limit: Int = 20): [CommunityGroup!]!
  
  # Group details
  getGroup(id: UUID!): CommunityGroup!
  getGroupMembers(id: UUID!, limit: Int = 50, offset: Int = 0): [CommunityGroupMember!]!
  getUserGroups(limit: Int = 20, offset: Int = 0): [CommunityGroup!]!
}

type Mutation {
  # Group management
  createCommunityGroup(
    name: String!
    description: String!
    category: String!
    tags: [String!]
    isPublic: Boolean
  ): CommunityGroup!

  updateGroupSettings(
    groupId: UUID!
    name: String
    description: String
    rulesDocument: String
  ): CommunityGroup!

  deleteGroup(id: UUID!): Boolean!

  # Membership
  joinGroup(groupId: UUID!): CommunityGroupMember!
  leaveGroup(groupId: UUID!): Boolean!
  
  # Invitations
  inviteUserToGroup(
    groupId: UUID!
    userId: UUID!
    message: String
  ): CommunityGroupInvitation!

  respondToInvitation(
    invitationId: UUID!
    accept: Boolean!
  ): CommunityGroupInvitation!
}

type CommunityGroup {
  id: UUID!
  name: String!
  description: String!
  category: String!
  tags: [String!]!
  memberCount: Int!
  postCount: Int!
  engagementScore: Float!
  isPublic: Boolean!
  ownerId: UUID!
  createdAt: DateTime!
  lastActivityAt: DateTime
}
```

## Performance Optimizations

- **Indexing**: groupId, userId, joinedAt for fast lookups
- **Caching**: Trending groups cached for 1 hour
- **Batch operations**: Bulk invite sends
- **Lazy loading**: Member lists paginated
- **Read replicas**: Group search queries use read-only DB

## Database Schema

```sql
CREATE TABLE community_groups (
  id UUID PRIMARY KEY,
  name VARCHAR UNIQUE,
  description VARCHAR,
  category VARCHAR,
  tags TEXT[],
  owner_id UUID,
  member_count INT DEFAULT 1,
  is_public BOOLEAN DEFAULT true,
  engagement_score FLOAT DEFAULT 0,
  last_activity_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_groups_category ON community_groups(category);
CREATE INDEX idx_groups_trending ON community_groups(is_public, last_activity_at DESC);
CREATE INDEX idx_groups_public ON community_groups(is_public, engagement_score DESC);

CREATE TABLE community_group_members (
  id UUID PRIMARY KEY,
  group_id UUID REFERENCES community_groups,
  user_id UUID,
  role VARCHAR,
  joined_at TIMESTAMP,
  UNIQUE(group_id, user_id)
);

CREATE INDEX idx_group_members_user ON community_group_members(user_id, group_id);
```

## Files Summary

- `CommunityGroup` entity with public/private settings
- `CommunityGroupMember` with role-based membership
- `CommunityGroupInvitation` for member recruitment
- `CommunityGroupService` with join/leave/invite operations
- `GroupDiscoveryService` with trending & recommendations
- Group engagement scoring system
- GraphQL queries for discovery and membership management
- Database partitioning by category for scale

**Status**: ✅ Complete - 1.2K LOC

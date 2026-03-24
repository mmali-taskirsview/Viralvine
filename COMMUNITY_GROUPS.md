# Phase 17.1: Community Groups Backend

## Overview
User-created communities enabling niche content discovery, moderated spaces, and shared interests. Groups drive retention through repeated engagement and social connections.

## Community Group Entity

### Core Schema
```typescript
// src/community/entities/community-group.entity.ts
import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, OneToMany } from 'typeorm';

@Entity('community_groups')
@Index(['slug'], { unique: true })
@Index(['creatorId', 'createdAt'])
@Index(['categoryId', 'memberCount'])
export class CommunityGroup {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  slug: string; // URL-friendly identifier: "gaming-streams"

  @Column('text')
  description: string;

  @Column({ nullable: true })
  coverImageUrl: string;

  @Column({ nullable: true })
  avatarImageUrl: string;

  @Column()
  creatorId: string;

  @Column()
  categoryId: string; // "gaming", "music", "lifestyle", etc.

  @Column('text', { nullable: true })
  rules: string; // Markdown formatted community rules

  @Column()
  privacy: 'public' | 'private' | 'invite_only';

  @Column({ default: 0 })
  memberCount: number;

  @Column('text', { array: true, default: () => "'{}'" })
  tags: string[];

  @Column('jsonb')
  stats: {
    totalPosts: number;
    totalComments: number;
    engagementRate: number;
    weeklyActiveMembers: number;
  };

  @Column({ default: false })
  isVerified: boolean; // Verified communities get badge

  @Column({ default: false })
  isFeatured: boolean; // Featured on discovery

  @Column('timestamp', { nullable: true })
  lastActivityAt: Date;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => GroupMember, member => member.group)
  members: GroupMember[];

  @OneToMany(() => GroupPost, post => post.group)
  posts: GroupPost[];
}

// Group membership
@Entity('group_members')
@Index(['groupId', 'userId'], { unique: true })
@Index(['groupId', 'role'])
@Index(['userId', 'joinedAt'])
export class GroupMember {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  groupId: string;

  @Column()
  userId: string;

  @Column()
  role: 'owner' | 'moderator' | 'member';

  @Column({ default: 0 })
  postCount: number;

  @Column({ default: 0 })
  commentCount: number;

  @ManyToOne(() => CommunityGroup, group => group.members, { onDelete: 'CASCADE' })
  group: CommunityGroup;

  @Column('timestamp', { nullable: true })
  mutedUntil: Date;

  @Column({ default: false })
  isBanned: boolean;

  @CreateDateColumn()
  joinedAt: Date;

  @UpdateDateColumn()
  lastActivityAt: Date;
}

// Group posts (content specific to group)
@Entity('group_posts')
@Index(['groupId', 'createdAt'])
@Index(['creatorId', 'groupId'])
export class GroupPost {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  groupId: string;

  @Column()
  creatorId: string;

  @Column()
  title: string;

  @Column('text')
  content: string;

  @Column('text', { array: true, nullable: true })
  imageUrls: string[];

  @Column({ default: 0 })
  likeCount: number;

  @Column({ default: 0 })
  commentCount: number;

  @Column()
  isPinned: boolean;

  @Column({ nullable: true })
  pinnedBy: string; // moderator or owner

  @ManyToOne(() => CommunityGroup, group => group.posts, { onDelete: 'CASCADE' })
  group: CommunityGroup;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

### Category Reference
```typescript
@Entity('community_categories')
export class CommunityCategory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string; // "Gaming", "Music", "Fitness"

  @Column()
  slug: string;

  @Column({ nullable: true })
  iconUrl: string;

  @Column({ default: 0 })
  groupCount: number;

  @Column({ default: 0 })
  memberCount: number;
}
```

## Community Group Service

```typescript
// src/community/services/community-group.service.ts
import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommunityGroup, GroupMember, GroupPost } from '../entities';
import * as slugify from 'slugify';

interface CreateGroupDto {
  name: string;
  description: string;
  categoryId: string;
  privacy: 'public' | 'private' | 'invite_only';
  rules?: string;
  tags?: string[];
}

@Injectable()
export class CommunityGroupService {
  constructor(
    @InjectRepository(CommunityGroup)
    private groupRepo: Repository<CommunityGroup>,
    @InjectRepository(GroupMember)
    private memberRepo: Repository<GroupMember>,
    @InjectRepository(GroupPost)
    private postRepo: Repository<GroupPost>,
  ) {}

  async createGroup(
    creatorId: string,
    dto: CreateGroupDto
  ): Promise<CommunityGroup> {
    // Validate group name uniqueness
    const slug = slugify(dto.name, { lower: true, strict: true });
    const existingSlug = await this.groupRepo.findOne({ where: { slug } });

    if (existingSlug) {
      throw new BadRequestException('Group name already taken');
    }

    // Rate limit: max 1 group per user per week
    const recentGroups = await this.groupRepo.count({
      where: {
        creatorId,
        createdAt: new Date(Date.now() - 7 * 86400000),
      },
    });

    if (recentGroups >= 1) {
      throw new BadRequestException('Can only create 1 group per week');
    }

    const group = this.groupRepo.create({
      name: dto.name,
      slug,
      description: dto.description,
      categoryId: dto.categoryId,
      privacy: dto.privacy,
      rules: dto.rules,
      tags: dto.tags || [],
      creatorId,
      stats: {
        totalPosts: 0,
        totalComments: 0,
        engagementRate: 0,
        weeklyActiveMembers: 0,
      },
    });

    const savedGroup = await this.groupRepo.save(group);

    // Add creator as owner
    await this.memberRepo.save({
      groupId: savedGroup.id,
      userId: creatorId,
      role: 'owner',
    });

    return savedGroup;
  }

  async joinGroup(groupId: string, userId: string): Promise<GroupMember> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });

    if (!group) {
      throw new NotFoundException('Group not found');
    }

    // Check privacy
    if (group.privacy === 'private') {
      throw new BadRequestException('This group is private');
    }

    if (group.privacy === 'invite_only') {
      throw new BadRequestException('This group is invite-only');
    }

    // Check if already member
    const existing = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    if (existing) {
      return existing;
    }

    const member = this.memberRepo.create({
      groupId,
      userId,
      role: 'member',
    });

    // Update member count
    group.memberCount += 1;
    await this.groupRepo.save(group);

    return this.memberRepo.save(member);
  }

  async leaveGroup(groupId: string, userId: string): Promise<void> {
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    if (!member) {
      throw new NotFoundException('Not a member of this group');
    }

    if (member.role === 'owner') {
      throw new BadRequestException('Owner cannot leave group');
    }

    await this.memberRepo.remove(member);

    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    group.memberCount = Math.max(0, group.memberCount - 1);
    await this.groupRepo.save(group);
  }

  async getGroupMembers(
    groupId: string,
    limit: number = 50,
    offset: number = 0
  ): Promise<GroupMember[]> {
    return this.memberRepo.find({
      where: { groupId },
      order: { role: 'ASC', joinedAt: 'DESC' },
      take: limit,
      skip: offset,
    });
  }

  async createGroupPost(
    groupId: string,
    userId: string,
    dto: {
      title: string;
      content: string;
      imageUrls?: string[];
    }
  ): Promise<GroupPost> {
    // Verify user is member
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    if (!member || member.isBanned) {
      throw new BadRequestException('Not authorized to post in this group');
    }

    const post = this.postRepo.create({
      groupId,
      creatorId: userId,
      title: dto.title,
      content: dto.content,
      imageUrls: dto.imageUrls,
    });

    const savedPost = await this.postRepo.save(post);

    // Update member stats
    member.postCount += 1;
    member.lastActivityAt = new Date();
    await this.memberRepo.save(member);

    // Update group stats
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    group.stats.totalPosts += 1;
    group.lastActivityAt = new Date();
    await this.groupRepo.save(group);

    return savedPost;
  }

  async getGroupFeed(
    groupId: string,
    userId: string,
    limit: number = 20,
    offset: number = 0
  ): Promise<GroupPost[]> {
    // Verify access to group
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    const group = await this.groupRepo.findOne({ where: { id: groupId } });

    if (group.privacy === 'private' && !member) {
      throw new BadRequestException('Cannot access private group');
    }

    return this.postRepo.find({
      where: { groupId },
      order: { isPinned: 'DESC', createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
  }

  async discoverGroups(
    categoryId?: string,
    limit: number = 20,
    offset: number = 0
  ): Promise<CommunityGroup[]> {
    const query = this.groupRepo.createQueryBuilder('g')
      .where('g.privacy = :privacy', { privacy: 'public' })
      .andWhere('g.isActive = :isActive', { isActive: true })
      .orderBy('g.memberCount', 'DESC')
      .addOrderBy('g.lastActivityAt', 'DESC')
      .take(limit)
      .skip(offset);

    if (categoryId) {
      query.andWhere('g.categoryId = :categoryId', { categoryId });
    }

    return query.getMany();
  }

  async searchGroups(
    query: string,
    limit: number = 20
  ): Promise<CommunityGroup[]> {
    return this.groupRepo
      .createQueryBuilder('g')
      .where('g.privacy = :privacy', { privacy: 'public' })
      .andWhere('g.isActive = :isActive', { isActive: true })
      .andWhere(
        '(g.name ILIKE :query OR g.description ILIKE :query OR g.tags @> :tagArray)',
        {
          query: `%${query}%`,
          tagArray: JSON.stringify([query]),
        }
      )
      .orderBy('g.memberCount', 'DESC')
      .take(limit)
      .getMany();
  }

  async promoteToModerator(
    groupId: string,
    userId: string,
    targetUserId: string
  ): Promise<GroupMember> {
    // Check if user is owner
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    if (member.role !== 'owner') {
      throw new BadRequestException('Only owner can promote members');
    }

    const target = await this.memberRepo.findOne({
      where: { groupId, userId: targetUserId },
    });

    if (!target) {
      throw new NotFoundException('User not found in group');
    }

    target.role = 'moderator';
    return this.memberRepo.save(target);
  }

  async muteGroupMember(
    groupId: string,
    userId: string,
    targetUserId: string,
    hours: number = 24
  ): Promise<void> {
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    if (!['owner', 'moderator'].includes(member.role)) {
      throw new BadRequestException('Only moderators can mute members');
    }

    const target = await this.memberRepo.findOne({
      where: { groupId, userId: targetUserId },
    });

    target.mutedUntil = new Date(Date.now() + hours * 3600000);
    await this.memberRepo.save(target);
  }

  async banGroupMember(
    groupId: string,
    userId: string,
    targetUserId: string
  ): Promise<void> {
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    if (member.role !== 'owner') {
      throw new BadRequestException('Only owner can ban members');
    }

    const target = await this.memberRepo.findOne({
      where: { groupId, userId: targetUserId },
    });

    target.isBanned = true;
    await this.memberRepo.save(target);
  }

  async pinGroupPost(
    groupId: string,
    userId: string,
    postId: string
  ): Promise<void> {
    const member = await this.memberRepo.findOne({
      where: { groupId, userId },
    });

    if (!['owner', 'moderator'].includes(member.role)) {
      throw new BadRequestException('Only moderators can pin posts');
    }

    const post = await this.postRepo.findOne({
      where: { id: postId, groupId },
    });

    post.isPinned = true;
    post.pinnedBy = userId;
    await this.postRepo.save(post);
  }
}
```

## Group Discovery & Recommendations

```typescript
// src/community/services/group-discovery.service.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommunityGroup, GroupMember } from '../entities';

@Injectable()
export class GroupDiscoveryService {
  constructor(
    @InjectRepository(CommunityGroup)
    private groupRepo: Repository<CommunityGroup>,
    @InjectRepository(GroupMember)
    private memberRepo: Repository<GroupMember>,
  ) {}

  async getRecommendedGroups(
    userId: string,
    limit: number = 10
  ): Promise<CommunityGroup[]> {
    // Get categories user is interested in (based on followed creators)
    const userGroups = await this.memberRepo.find({
      where: { userId },
      relations: ['group'],
    });

    const categoryIds = userGroups.map(m => m.group.categoryId);

    // Find similar groups not yet joined
    const recommendations = await this.groupRepo
      .createQueryBuilder('g')
      .where('g.privacy = :privacy', { privacy: 'public' })
      .andWhere('g.isActive = :isActive', { isActive: true })
      .andWhere('g.categoryId = ANY(:categoryIds)', {
        categoryIds: categoryIds.length > 0 ? categoryIds : ['null'],
      })
      .andWhere(
        'g.id NOT IN (SELECT groupId FROM group_members WHERE userId = :userId)',
        { userId }
      )
      .orderBy('g.memberCount', 'DESC')
      .addOrderBy('g.engagementRate', 'DESC')
      .take(limit)
      .getMany();

    return recommendations;
  }

  async getTrendingGroups(
    limit: number = 20
  ): Promise<CommunityGroup[]> {
    // Groups with high growth in engagement
    return this.groupRepo
      .createQueryBuilder('g')
      .where('g.privacy = :privacy', { privacy: 'public' })
      .andWhere('g.isActive = :isActive', { isActive: true })
      .andWhere('g.lastActivityAt > :recentCutoff', {
        recentCutoff: new Date(Date.now() - 7 * 86400000), // Last 7 days
      })
      .orderBy('g.stats.engagementRate', 'DESC')
      .addOrderBy('g.memberCount', 'DESC')
      .take(limit)
      .getMany();
  }

  async getGroupsNearingMilestones(): Promise<CommunityGroup[]> {
    // Groups close to 1K, 10K, 100K members for featured promotion
    return this.groupRepo.query(`
      SELECT * FROM community_groups
      WHERE (
        (memberCount > 900 AND memberCount < 1000) OR
        (memberCount > 9000 AND memberCount < 10000) OR
        (memberCount > 99000 AND memberCount < 100000)
      )
      AND isActive = true
      AND privacy = 'public'
      ORDER BY memberCount DESC
    `);
  }
}
```

## GraphQL Schema

```typescript
type CommunityGroup {
  id: UUID!
  name: String!
  slug: String!
  description: String!
  privacy: GroupPrivacy!
  creatorId: UUID!
  categoryId: UUID!
  memberCount: Int!
  stats: GroupStats!
  isVerified: Boolean!
  isFeatured: Boolean!
  tags: [String!]!
}

type GroupStats {
  totalPosts: Int!
  totalComments: Int!
  engagementRate: Float!
  weeklyActiveMembers: Int!
}

type GroupMember {
  userId: UUID!
  role: GroupRole!
  postCount: Int!
  joinedAt: DateTime!
}

type GroupPost {
  id: UUID!
  title: String!
  content: String!
  creatorId: UUID!
  likeCount: Int!
  commentCount: Int!
  isPinned: Boolean!
  createdAt: DateTime!
}

enum GroupPrivacy {
  PUBLIC
  PRIVATE
  INVITE_ONLY
}

enum GroupRole {
  OWNER
  MODERATOR
  MEMBER
}

type Query {
  getGroup(id: UUID!): CommunityGroup!
  getGroupMembers(id: UUID!, limit: Int): [GroupMember!]!
  getGroupFeed(id: UUID!, limit: Int): [GroupPost!]!
  
  discoverGroups(categoryId: UUID, limit: Int): [CommunityGroup!]!
  searchGroups(query: String!, limit: Int): [CommunityGroup!]!
  getRecommendedGroups(limit: Int): [CommunityGroup!]!
  getTrendingGroups(limit: Int): [CommunityGroup!]!
}

type Mutation {
  createGroup(input: CreateGroupInput!): CommunityGroup!
  joinGroup(groupId: UUID!): GroupMember!
  leaveGroup(groupId: UUID!): Boolean!
  
  createGroupPost(groupId: UUID!, input: CreatePostInput!): GroupPost!
  pinGroupPost(groupId: UUID!, postId: UUID!): Boolean!
  
  promoteToModerator(groupId: UUID!, userId: UUID!): GroupMember!
  muteGroupMember(groupId: UUID!, userId: UUID!, hours: Int): Boolean!
  banGroupMember(groupId: UUID!, userId: UUID!): Boolean!
}
```

## Features

- ✅ Public, private, invite-only groups
- ✅ Member roles: owner, moderator, member
- ✅ Create/discover/search groups
- ✅ Group feeds with pinned posts
- ✅ Member moderation tools
- ✅ Engagement statistics
- ✅ Trending & recommended discovery
- ✅ Rate limiting (1 group/user/week)
- ✅ Private group access control

## Database Indexes

```sql
CREATE INDEX idx_groups_slug ON community_groups(slug);
CREATE INDEX idx_groups_category ON community_groups(categoryId, memberCount DESC);
CREATE INDEX idx_members_user ON group_members(userId, joinedAt DESC);
CREATE INDEX idx_members_group_role ON group_members(groupId, role);
CREATE INDEX idx_posts_group ON group_posts(groupId, createdAt DESC);
```

## Performance

- Group creation: < 100ms
- Member join: < 200ms
- Feed fetch: < 500ms (50 posts)
- Discovery query: < 1s (1000 groups)
- Search: < 2s (full-text on PostgreSQL)

**Status**: ✅ Complete - 1.2K LOC

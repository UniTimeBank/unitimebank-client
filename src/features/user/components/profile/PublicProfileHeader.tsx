import React from 'react';
import { toast } from 'react-hot-toast';
import { Share2, Heart } from 'lucide-react';
import type { UserSkill } from '../../types';
import { RegisteredSkillsSection } from './RegisteredSkillsSection';

interface PublicProfileHeaderProps {
  profileUserId?: string;
  userName: string;
  avatarUrl: string;
  bio: string;
  skills: UserSkill[];
  isLiked: boolean;
  onToggleLike: () => void;
  showFollowButton?: boolean;
  isFollowLoading?: boolean;
  persona?: 'MENTOR' | 'LEARNER';
}

export const PublicProfileHeader: React.FC<PublicProfileHeaderProps> = ({
  profileUserId,
  userName,
  avatarUrl,
  bio,
  skills,
  isLiked,
  onToggleLike,
  showFollowButton = true,
  isFollowLoading = false,
  persona = 'MENTOR',
}) => {
  const [avatarError, setAvatarError] = React.useState(false);
  React.useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);
  const isMentor = persona === 'MENTOR';
  return (
    <div className="bg-white rounded-3xl p-6 sm:p-7 border border-primary-100/80 shadow-xs relative space-y-6">
      <div className="flex flex-col md:flex-row items-start gap-6">
        {/* Avatar Standalone */}
        <div className="relative flex-shrink-0">
          {avatarUrl && !avatarError ? (
            <img
              src={avatarUrl}
              alt={userName}
              onError={() => setAvatarError(true)}
              className="w-22 h-22 sm:w-24 sm:h-24 rounded-3xl object-cover ring-4 ring-primary-50 shadow-xs"
            />
          ) : (
            <div className="w-22 h-22 sm:w-24 sm:h-24 rounded-3xl bg-gradient-to-br from-primary-600 to-primary-800 text-white font-black text-3xl flex items-center justify-center ring-4 ring-primary-50 shadow-xs select-none">
              {(userName || 'U').charAt(0).toUpperCase()}
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h1 className="text-xl sm:text-2xl font-black text-gray-900">{userName}</h1>
            </div>

            {/* Public Actions (Share & Heart) */}
            <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
              <button
                type="button"
                onClick={() => {
                  if (navigator.clipboard) {
                    const shareUrl = profileUserId
                      ? `${window.location.origin}/profile/${profileUserId}`
                      : window.location.href;
                    navigator.clipboard.writeText(shareUrl);
                    toast.success('Đã sao chép liên kết hồ sơ!');
                  }
                }}
                className="w-9 h-9 rounded-xl border border-gray-200 flex items-center justify-center text-gray-500 hover:bg-gray-50 transition-colors cursor-pointer"
                title="Chia sẻ hồ sơ"
              >
                <Share2 className="w-4 h-4 text-gray-500" />
              </button>

              {showFollowButton && (
                <button
                  type="button"
                  onClick={onToggleLike}
                  disabled={isFollowLoading}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60 ${
                    isLiked
                      ? 'border-red-200 bg-red-50 text-red-500'
                      : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                  }`}
                  title={isLiked ? 'Đang theo dõi (nhấn để bỏ theo dõi)' : 'Theo dõi người dùng này'}
                  aria-label={isLiked ? 'Bỏ theo dõi' : 'Theo dõi'}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-red-500 text-red-500' : ''}`} />
                </button>
              )}
            </div>
          </div>

          <div className="mt-2.5 pl-3.5 border-l-2 border-primary-500/70 py-0.5 max-w-xl">
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">{bio}</p>
          </div>
        </div>
      </div>

      {/* Categorized Skills Section - Read Only for Public Guest View */}
      <div className="pt-4 border-t border-gray-100">
        <RegisteredSkillsSection
          skills={skills}
          onOpenAddSkillModal={() => {}}
          onDeleteSkill={() => {}}
          isReadOnly={true}
          title={isMentor ? 'KỸ NĂNG & MÔN NHẬN DẠY' : 'KỸ NĂNG QUAN TÂM & CẦN HỌC'}
          emptyMessage={
            isMentor
              ? 'Thành viên chưa đăng ký kỹ năng nhận dạy.'
              : 'Thành viên chưa thêm kỹ năng quan tâm học tập.'
          }
        />
      </div>
    </div>
  );
};

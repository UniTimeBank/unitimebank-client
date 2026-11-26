import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, ImageIcon, AlertCircle, CheckCircle2, Circle, ArrowRight } from 'lucide-react';
import { Button, Input, Select } from '@/shared/components/ui';
import { SkillCategoryName } from '../../types';
import { TIMELINE_OPTIONS, CATEGORY_PRESET_IMAGES, FALLBACK_CATEGORY_IMAGES, POST_CATEGORIES } from '../../constants';
import { RichTextEditor } from './RichTextEditor';
import { DesiredSlotsSelector } from './DesiredSlotsSelector';
import { useLearnerRequestForm, type LearnerRequestFormState } from '../../hooks';
import { useGetOnboardingTasksQuery, useGetLoginStreakQuery } from '@/core/api/user/userApi';
import { useUploadFileDirectMutation } from '@/core/api/upload/uploadApi';
import { toast } from '@/shared/utils';

export type { LearnerRequestFormState };

interface LearnerRequestFormProps {
  onPreviewChange?: (state: LearnerRequestFormState) => void;
}

const CATEGORY_OPTIONS = POST_CATEGORIES.filter((c) => c.value !== 'All');

export const LearnerRequestForm: React.FC<LearnerRequestFormProps> = ({ onPreviewChange }) => {
  const navigate = useNavigate();
  const { data: onboardingData } = useGetOnboardingTasksQuery();
  const { data: streakData } = useGetLoginStreakQuery();

  const {
    subject,
    category,
    coverImage,
    shortDescription,
    goals,
    durationMinutes,
    userBalance,
    isWalletLoading,
    isInsufficientBalance,
    timeline,
    desiredSlots,
    errors,
    errorMessage,
    isLoading,
    setCategory,
    setCoverImage,
    setShortDescription,
    setDurationMinutes,
    handleQuickDurationSelect,
    handleStepDuration,
    setTimeline,
    setDesiredSlots,
    handleSubjectChange,
    handleShortDescriptionChange,
    handleGoalsChange,
    handleSubmit,
  } = useLearnerRequestForm(onPreviewChange);

  const [uploadFileDirect, { isLoading: isUploadingCover }] = useUploadFileDirectMutation();

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const prevCover = coverImage;
    const localPreview = URL.createObjectURL(file);
    setCoverImage(localPreview);
    try {
      const uploaded = await uploadFileDirect({
        file,
        purpose: 'POST_ATTACHMENT',
      }).unwrap();
      setCoverImage(uploaded.secureUrl);
    } catch (err) {
      console.error('Failed to upload cover image:', err);
      setCoverImage(prevCover);
      toast.error('Tải ảnh bìa thất bại', 'Vui lòng thử lại hoặc chọn ảnh mẫu có sẵn.');
    } finally {
      URL.revokeObjectURL(localPreview);
      e.target.value = '';
    }
  };

  const categoryPresets = React.useMemo(() => {
    const rawCat = (category || SkillCategoryName.PROGRAMMING).toUpperCase();
    return CATEGORY_PRESET_IMAGES[rawCat] || CATEGORY_PRESET_IMAGES.PROGRAMMING || [];
  }, [category]);

  const timelineOptions = TIMELINE_OPTIONS.map((opt) => ({
    value: opt.label,
    label: opt.label,
  }));

  if (isWalletLoading) {
    return (
      <div className="bg-white rounded-3xl p-12 border border-slate-200/80 shadow-xs flex flex-col items-center justify-center space-y-3">
        <div className="w-8 h-8 border-3 border-primary-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-bold text-slate-500">Đang kiểm tra số dư ví...</p>
      </div>
    );
  }

  if (isInsufficientBalance) {
    const isCompleted7DaysCheckin = Boolean(
      streakData?.currentStreak && streakData.currentStreak >= 7,
    );
    const isCheckinDone = Boolean(streakData?.isCheckedInToday || isCompleted7DaysCheckin);

    const allTasks = [
      {
        id: 'profile',
        title: 'Cập nhật thông tin cá nhân (Avatar + Bio)',
        reward: '+10 Credit',
        isDone: Boolean(onboardingData?.profileCompleted),
        actionLabel: 'Cập nhật',
        onAction: () => navigate('/profile', { state: { action: 'EDIT_PROFILE' } }),
      },
      {
        id: 'schedule',
        title: 'Thiết lập lịch rảnh khả dụng',
        reward: '+10 Credit',
        isDone: Boolean(onboardingData?.scheduleCreated),
        actionLabel: 'Tạo lịch',
        onAction: () => navigate('/manage/schedule?tab=RECURRING'),
      },
      {
        id: 'skills',
        title: 'Khai báo kỹ năng thế mạnh',
        reward: '+10 Credit',
        isDone: Boolean(onboardingData?.skillAdded),
        actionLabel: 'Thêm kỹ năng',
        onAction: () => navigate('/profile', { state: { action: 'ADD_SKILL' } }),
      },
      {
        id: 'checkin',
        title: 'Điểm danh hằng ngày nhận thưởng',
        reward: '+60 Credit',
        isDone: isCheckinDone,
        actionLabel: 'Điểm danh',
        onAction: () => navigate('/profile'),
      },
    ];

    const pendingTasks = allTasks.filter((t) => !t.isDone);

    return (
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/80 shadow-xs space-y-6 animate-in fade-in duration-200">
        {/* Header */}
        <div className="border-b border-slate-100 pb-4">
          <h2 className="text-lg font-black text-slate-900">
            Thông Tin Yêu Cầu Tìm Mentor
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Phát sóng môn học hoặc thắc mắc của bạn để các Mentor giỏi trong cộng đồng hỗ trợ.
          </p>
        </div>

        {/* Minimal Clean Notice Banner */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100/80 text-amber-800 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                Cần tối thiểu 30 Credit để phát sóng yêu cầu
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Ví hiện có: <strong className="text-slate-800 font-semibold">{userBalance} Credit</strong> (cần thêm <strong className="text-slate-800 font-semibold">{Math.max(0, 30 - userBalance)} Credit</strong>)
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200/60 self-start sm:self-auto">
            Chưa đủ số dư
          </span>
        </div>

        {/* Tasks Section or Completed Notice */}
        {pendingTasks.length > 0 ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-slate-800">
                Nhiệm vụ nhận thêm Credit
              </span>
              <span className="text-[11px] text-slate-400">
                Hoàn thành để nhận Credit miễn phí
              </span>
            </div>

            <div className="rounded-2xl border border-slate-200/70 divide-y divide-slate-100 overflow-hidden bg-white">
              {pendingTasks.map((task) => (
                <div
                  key={task.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-medium text-slate-800 truncate">
                      {task.title}
                    </span>
                    <span className="text-[11px] font-bold text-emerald-600 shrink-0">
                      {task.reward}
                    </span>
                  </div>

                  <div className="shrink-0">
                    <button
                      type="button"
                      onClick={task.onAction}
                      className="text-xs font-bold text-slate-700 hover:text-slate-900 hover:underline flex items-center gap-1 transition-colors cursor-pointer py-0.5 px-2 rounded-lg hover:bg-slate-100"
                    >
                      <span>{task.actionLabel}</span>
                      <ArrowRight className="w-3 h-3 text-slate-400" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-5 rounded-2xl border border-slate-200/70 bg-slate-50/60 text-center space-y-1.5">
            <div className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-emerald-100/70 text-emerald-700 mx-auto">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <h4 className="text-xs font-bold text-slate-900">
              {isCompleted7DaysCheckin
                ? 'Đã nhận trọn vẹn phần thưởng khởi tạo'
                : 'Đã hoàn thành các nhiệm vụ hôm nay'}
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              {isCompleted7DaysCheckin
                ? 'Bạn đã hoàn tất tất cả nhiệm vụ nhận Credit miễn phí.'
                : 'Bạn đã hoàn tất các nhiệm vụ hôm nay. Hãy quay lại vào ngày mai để tiếp tục chuỗi điểm danh.'}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200/80 shadow-xs space-y-6">
      <div className="border-b border-gray-100 pb-4">
        <h2 className="text-lg font-black text-gray-900">
          Thông Tin Yêu Cầu Tìm Mentor
        </h2>
        <p className="text-xs text-gray-500 mt-0.5">
          Phát sóng môn học hoặc thắc mắc của bạn để các Mentor giỏi trong cộng đồng hỗ trợ.
        </p>
      </div>

      {/* Subject Name */}
      <div id="field-learner-subject">
        <Input
          label="TÊN MÔN HỌC / KỸ NĂNG CẦN HỌC *"
          value={subject}
          onChange={(e) => handleSubjectChange(e.target.value)}
          placeholder="Ví dụ: Giải tích 1, Thiết kế UI/UX, Guitar cơ bản"
          error={errors.subject}
        />
      </div>

      {/* Skill Category */}
      <div id="field-learner-category">
        <Select
          label="DANH MỤC KỸ NĂNG *"
          options={CATEGORY_OPTIONS}
          value={category}
          onChange={(val) => {
            const newCat = val as SkillCategoryName;
            setCategory(newCat);
            const newPresets =
              CATEGORY_PRESET_IMAGES[newCat.toUpperCase()] || CATEGORY_PRESET_IMAGES.PROGRAMMING;
            if (newPresets && newPresets.length > 0) {
              setCoverImage(newPresets[0]);
            }
          }}
        />
      </div>

      {/* Cover Image Selector */}
      <div id="field-learner-coverImage">
        <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 mb-1.5">
          ẢNH BÌA BÀI ĐĂNG
        </label>
        <div className="space-y-3">
          {/* Upload Box / Active Preview - Tỉ lệ 16:10 đồng bộ chuẩn card xem trước */}
          <div className="relative aspect-[16/10] sm:h-48 w-full rounded-2xl overflow-hidden bg-gray-50 border-2 border-dashed border-gray-200 hover:border-primary-400 transition-all flex flex-col items-center justify-center group cursor-pointer shadow-2xs">
            {coverImage ? (
              <>
                <img src={coverImage} alt="Cover Preview" className="w-full h-full object-cover" />
                <div className={`absolute inset-0 bg-black/40 ${isUploadingCover ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity flex items-center justify-center`}>
                  <label className="px-3.5 py-2 bg-white text-gray-900 text-xs font-bold rounded-xl shadow-md cursor-pointer hover:bg-gray-100 flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingCover ? 'Đang tải ảnh lên...' : 'Tải ảnh khác'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isUploadingCover}
                      className="hidden"
                      onChange={handleFileUpload}
                    />
                  </label>
                </div>
              </>
            ) : (
              <label className="flex flex-col items-center gap-1.5 cursor-pointer p-4 text-center">
                <ImageIcon className="w-8 h-8 text-gray-400 group-hover:text-primary-500 transition-colors" />
                <span className="text-xs font-bold text-gray-700">Nhấp để tải ảnh từ máy tính</span>
                <span className="text-[11px] text-gray-400">PNG, JPG, WEBP tối đa 5MB</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFileUpload}
                />
              </label>
            )}
          </div>

          {/* Preset Images Quick Selector Theo Danh Mục - Tỉ lệ 16:10 đồng bộ */}
          <div>
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
              HOẶC CHỌN ẢNH MẪU THEO DANH MỤC:
            </span>
            <div className="grid grid-cols-4 gap-2.5">
              {categoryPresets.map((imgUrl, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setCoverImage(imgUrl)}
                  className={`relative aspect-[16/10] rounded-xl overflow-hidden border-2 transition-all cursor-pointer shadow-2xs ${
                    coverImage === imgUrl
                      ? 'border-primary-600 ring-2 ring-primary-200 scale-102'
                      : 'border-transparent hover:opacity-80'
                  }`}
                >
                  <img src={imgUrl} alt={`Preset ${idx + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Short Summary Description */}
      <div id="field-learner-shortDescription">
        <Input
          label="MÔ TẢ TÓM TẮT *"
          labelRight={
            <span className="text-[11px] font-medium text-slate-400">
              {shortDescription.length}/150
            </span>
          }
          maxLength={150}
          value={shortDescription}
          onChange={(e) => handleShortDescriptionChange(e.target.value)}
          placeholder="Tóm tắt ngắn 1-2 câu vướng mắc hoặc nhu cầu cần hỗ trợ"
          error={errors.shortDescription}
        />
      </div>

      {/* Learning Goals Rich Text Editor */}
      <div id="field-learner-goals">
        <RichTextEditor
          label="NỘI DUNG CHI TIẾT & BÀI TẬP CẦN GIẢI ĐÁP *"
          value={goals}
          onChange={handleGoalsChange}
          placeholder="Mô tả cụ thể những bài tập vướng mắc hoặc kỹ năng bạn cần người hướng dẫn giải đáp..."
          minHeight="140px"
          error={errors.goals}
        />
      </div>

      {/* Unified Budget & Timeline Card (100% Width) */}
      <div id="field-learner-duration" className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/90 shadow-2xs space-y-5">
        {/* Phần 1: THỜI LƯỢNG HỌC & NGÂN SÁCH */}
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h4 className="text-xs font-bold text-slate-900 tracking-tight">
                THỜI LƯỢNG HỌC <span className="text-red-500">*</span>
              </h4>
              <p className="text-[11px] text-slate-400 font-normal mt-0.5">1 phút = 1 Credit (Tối thiểu 30 phút)</p>
            </div>
            <span className="text-[11px] text-primary-700 font-medium bg-primary-50 px-3 py-1 rounded-full border border-primary-100 whitespace-nowrap shrink-0">
              Số dư: <strong className="text-primary-900 font-semibold">{userBalance}</strong> Credit
            </span>
          </div>

          {/* 4 Presets Pills (Hàng trên - Full Width) */}
          <div className="grid grid-cols-4 gap-2.5">
            {[
              { mins: 30, label: '30p' },
              { mins: 45, label: '45p' },
              { mins: 60, label: '60p', desc: 'Chuẩn' },
              { mins: 90, label: '90p' },
            ].map((p) => {
              const isSelected = durationMinutes === p.mins;
              const isOverBalance = userBalance > 0 && p.mins > userBalance;

              return (
                <button
                  key={p.mins}
                  type="button"
                  onClick={() => handleQuickDurationSelect(p.mins)}
                  disabled={isOverBalance}
                  className={`h-11 rounded-xl text-center transition-all text-xs flex flex-col items-center justify-center border ${isSelected
                      ? 'border-primary-500 bg-primary-50/40 ring-1 ring-primary-500/80 text-primary-900 font-bold shadow-xs cursor-pointer'
                      : isOverBalance
                        ? 'bg-slate-50 text-slate-300 border-slate-200/60 cursor-not-allowed select-none'
                        : 'bg-white text-slate-700 hover:border-slate-300 border-slate-200 font-medium hover:bg-slate-50/70 cursor-pointer'
                    }`}
                >
                  <span className="font-bold text-xs leading-none">{p.label}</span>
                  {p.desc && (
                    <span
                      className={`text-[10px] mt-0.5 leading-none ${isSelected ? 'text-primary-700 font-medium' : 'text-slate-400 font-normal'
                        }`}
                    >
                      {p.desc}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* 15-min Stepper Input Box (Hàng dưới - Full Width) */}
          <div
            className={`w-full flex items-center justify-between rounded-xl border p-1.5 bg-white transition-all ${errors.duration
                ? 'border-red-400 ring-2 ring-red-50'
                : 'border-slate-200'
              }`}
          >
            <button
              type="button"
              onClick={() => handleStepDuration(-15)}
              disabled={durationMinutes <= 30}
              className="px-3.5 py-1.5 rounded-lg bg-slate-50 hover:bg-emerald-50 hover:text-emerald-700 active:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 font-medium text-xs border border-slate-200 transition-colors cursor-pointer"
            >
              - 15p
            </button>

            <div className="flex items-center gap-1.5 text-center">
              <span className="font-bold text-sm text-slate-900">{durationMinutes} phút</span>
              <span className="text-xs text-slate-400 font-normal">({durationMinutes} Credit)</span>
            </div>

            <button
              type="button"
              onClick={() => handleStepDuration(15)}
              disabled={userBalance > 0 && durationMinutes + 15 > userBalance}
              className="px-3.5 py-1.5 rounded-lg bg-slate-50 hover:bg-emerald-50 hover:text-emerald-700 active:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 font-medium text-xs border border-slate-200 transition-colors cursor-pointer"
            >
              + 15p
            </button>
          </div>
        </div>

        {/* Divider */}
        <div className="border-t border-slate-100" />

        {/* Phần 2: THỜI HẠN CẦN HỌC */}
        <div className="space-y-3.5">
          <div>
            <h4 className="text-xs font-bold text-slate-900 tracking-tight">
              THỜI HẠN CẦN HỌC <span className="text-red-500">*</span>
            </h4>
          </div>

          {/* 3 Nút Thời Hạn Nằm Ngang */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {TIMELINE_OPTIONS.map((opt) => {
              const isSelected = timeline === opt.value || timeline === opt.label;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTimeline(opt.value)}
                  className={`h-11 px-4 rounded-xl text-xs transition-all cursor-pointer border text-center flex items-center justify-center font-medium ${isSelected
                      ? 'border-primary-500 bg-primary-50/40 ring-1 ring-primary-500/80 text-primary-900 font-bold shadow-xs'
                      : 'bg-white text-slate-700 hover:border-slate-300 border-slate-200 hover:bg-slate-50/70'
                    }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Desired Slots Selector (Auto calculated based on durationMinutes & timeline) */}
      <div id="field-learner-slots">
        <DesiredSlotsSelector
          value={desiredSlots}
          onChange={setDesiredSlots}
          durationMinutes={durationMinutes}
          timeline={timeline}
          error={errors.slots}
        />
      </div>

      {/* Policy Banner */}
      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-1">
        <h5 className="text-xs font-bold text-slate-900">Chính sách Ký quỹ & Bảo vệ an toàn</h5>
        <p className="text-xs text-slate-500 leading-relaxed font-normal">
          Credit chỉ được tạm giữ ký quỹ khi bạn và Mentor xác nhận lịch dạy. Số dư được bảo toàn tuyệt đối cho đến khi bắt đầu buổi học.
        </p>
      </div>

      {/* Submit CTA */}
      <div className="pt-4 border-t border-gray-100 space-y-2">
        <Button
          type="submit"
          variant="primary"
          fullWidth
          size="md"
          disabled={isLoading || isInsufficientBalance}
          isLoading={isLoading}
          className={
            isInsufficientBalance
              ? 'opacity-60 cursor-not-allowed bg-slate-300 hover:bg-slate-300 border-slate-300 text-slate-700 shadow-none'
              : ''
          }
        >
          <span>
            {isInsufficientBalance
              ? `Không Đủ Credit Để Tạo Yêu Cầu (Cần Tối Thiểu 30 Credit)`
              : isLoading
                ? 'Đang đăng yêu cầu...'
                : 'Đăng Yêu Cầu Học'}
          </span>
        </Button>

        {isInsufficientBalance && (
          <p className="text-center text-xs text-amber-700 font-bold flex items-center justify-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Ví chỉ còn {userBalance} Credit. Vui lòng nạp thêm hoặc điểm danh nhận thêm Credit để tiếp tục.</span>
          </p>
        )}
      </div>
    </form>
  );
};

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Send,
  MessageSquare,
  Paperclip,
  FileText,
  Download,
  Loader2,
  Image as ImageIcon,
  FileArchive,
  FileCode,
  File,
} from 'lucide-react';
import type { InRoomChatMessage } from '../../types';
import { useUploadFileDirectMutation } from '@/core/api/upload';
import type { DirectUploadAsset } from '@/core/api/upload';
import { toast } from '@/shared/utils';

interface InRoomChatPanelProps {
  isOpen: boolean;
  roomId?: string;
  messages: InRoomChatMessage[];
  currentUserId?: string;
  onClose: () => void;
  onSendMessage: (
    content: string,
    attachmentUrl?: string,
    attachmentName?: string,
    attachmentAsset?: DirectUploadAsset,
  ) => void;
}

export const InRoomChatPanel: React.FC<InRoomChatPanelProps> = ({
  isOpen,
  roomId,
  messages,
  currentUserId,
  onClose,
  onSendMessage,
}) => {
  const [inputText, setInputText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name?: string } | null>(null);
  const [downloadingUrl, setDownloadingUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [uploadFileDirect, { isLoading: isUploading }] = useUploadFileDirectMutation();

  const handleDownloadFile = async (url: string, fileName: string) => {
    if (!url || downloadingUrl === url) return;
    setDownloadingUrl(url);
    try {
      let targetUrl = url;
      // Nếu là tệp Cloudinary (đặc biệt PDF/ZIP dạng raw có thể bị 401 ACL), xin signed download URL từ Backend
      if (url.includes('res.cloudinary.com/')) {
        try {
          const token = localStorage.getItem('accessToken');
          const rawApiUrl = import.meta.env.VITE_API_URL || '/api';
          const sigRes = await fetch(
            `${rawApiUrl}/uploads/download-url?url=${encodeURIComponent(url)}`,
            { headers: token ? { Authorization: `Bearer ${token}` } : {} },
          );
          if (sigRes.ok) {
            const sigData = await sigRes.json();
            if (sigData?.downloadUrl) {
              targetUrl = sigData.downloadUrl;
            }
          }
        } catch {
          // fallback to original url
        }
      }

      const response = await fetch(targetUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName || 'tai-lieu';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch {
      // Fallback: mở trực tiếp URL gốc (không gắn fl_attachment vào /raw/upload/ vì Cloudinary không hỗ trợ)
      const fallbackUrl =
        url.includes('/image/upload/')
          ? url.replace('/image/upload/', '/image/upload/fl_attachment/')
          : url;
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    } finally {
      setDownloadingUrl(null);
    }
  };

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        toast.error('Kích thước tệp không được vượt quá 10MB');
        return;
      }
      setSelectedFile(file);
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() && !selectedFile) return;

    let attachmentUrl: string | undefined;
    let attachmentName: string | undefined;
    let attachmentAsset: DirectUploadAsset | undefined;

    if (selectedFile) {
      try {
        const uploadRes = await uploadFileDirect({
          roomId: roomId || 'group-room',
          file: selectedFile,
          purpose: 'CHAT_ATTACHMENT',
        }).unwrap();
        attachmentUrl = uploadRes.secureUrl;
        attachmentName = uploadRes.originalFilename || selectedFile.name;
        attachmentAsset = uploadRes;
      } catch (err) {
        console.error('Upload group chat attachment failed:', err);
        toast.error('Không thể tải lên tệp đính kèm. Vui lòng thử lại.');
        return;
      }
    }

    onSendMessage(inputText.trim(), attachmentUrl, attachmentName, attachmentAsset);
    setInputText('');
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const formatFileName = (rawName?: string) => {
    if (!rawName) return 'Tài liệu đính kèm';
    let str = rawName.replace(/^[0-9a-fA-F-]{36}_/, '');
    try {
      for (let i = 0; i < 2; i++) {
        if (/[\u00C2-\u00C3\u00E1\u00BA\u00BB]/.test(str)) {
          const decoded = decodeURIComponent(escape(str));
          if (decoded && decoded !== str) {
            str = decoded;
          }
        }
      }
    } catch {}
    return str;
  };

  const isImageUrl = (url?: string, name?: string) => {
    const checkStr = `${url || ''} ${name || ''}`;
    return (
      checkStr.match(/\.(jpeg|jpg|gif|png|webp)($|\?)/i) != null ||
      checkStr.includes('/image/upload/')
    );
  };

  const getFileIcon = (fileName?: string) => {
    const ext = (fileName || '').split('.').pop()?.toLowerCase();
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext || '')) {
      return <FileArchive className="w-5 h-5 text-amber-500 shrink-0" />;
    }
    if (['py', 'java', 'cpp', 'c', 'cs', 'js', 'ts', 'html', 'css', 'json', 'sql'].includes(ext || '')) {
      return <FileCode className="w-5 h-5 text-purple-500 shrink-0" />;
    }
    if (['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt'].includes(ext || '')) {
      return <FileText className="w-5 h-5 text-rose-500 shrink-0" />;
    }
    return <File className="w-5 h-5 text-sky-500 shrink-0" />;
  };

  if (!isOpen) return null;

  return (
    <aside className="w-80 md:w-96 bg-white border-l border-slate-200 flex flex-col h-full z-20 shadow-xl transition-all duration-300">
      {/* Header */}
      <div className="h-16 px-4 border-b border-slate-100 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 text-slate-800 font-bold text-sm">
          <MessageSquare className="w-4 h-4 text-primary-700" />
          <span>Trò chuyện trong phòng</span>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Messages List */}
      <div className="flex-1 p-4 overflow-y-auto space-y-3.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs text-center p-4">
            <span className="text-3xl mb-2">💬</span>
            <p className="font-semibold text-slate-600">Chưa có tin nhắn nào.</p>
            <p className="mt-1">Gửi tin nhắn, hình ảnh hoặc tài liệu để trao đổi cùng nhau!</p>
          </div>
        ) : (
          messages.map((msg, index) => {
            const isMe = msg.senderId === currentUserId;
            let displayContent = msg.content || '';
            let effectiveAttachmentUrl = msg.attachmentUrl || (msg as any).fileUrl;
            let effectiveAttachmentName = msg.attachmentName || (msg as any).fileName;

            if (!effectiveAttachmentUrl) {
              if (
                displayContent.startsWith('http://') ||
                displayContent.startsWith('https://') ||
                displayContent.startsWith('/uploads/')
              ) {
                effectiveAttachmentUrl = displayContent;
                effectiveAttachmentName = displayContent.split('/').pop();
                displayContent = '';
              } else if (displayContent.startsWith('Đã gửi tệp: ')) {
                effectiveAttachmentName = displayContent.replace('Đã gửi tệp: ', '').trim();
                displayContent = '';
              }
            } else if (displayContent.startsWith('Đã gửi tệp: ')) {
              displayContent = '';
            }

            const hasAttachment = Boolean(effectiveAttachmentUrl || effectiveAttachmentName);
            const isImage = isImageUrl(effectiveAttachmentUrl, effectiveAttachmentName);
            const cleanFileName = formatFileName(effectiveAttachmentName);

            return (
              <div
                key={msg.id || index}
                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
              >
                {!isMe && (
                  <span className="text-[11px] font-semibold text-slate-500 mb-1 px-1">
                    {msg.senderName || 'Người học'}
                  </span>
                )}
                <div
                  className={`max-w-[88%] px-3.5 py-2.5 rounded-2xl text-xs md:text-sm break-words shadow-2xs overflow-hidden ${
                    isMe
                      ? 'bg-primary-700 text-white rounded-br-none'
                      : 'bg-slate-100 text-slate-800 rounded-bl-none border border-slate-200/60'
                  }`}
                >
                  {hasAttachment && (
                    <div className={displayContent ? 'mb-2' : ''}>
                      {isImage && effectiveAttachmentUrl ? (
                        <div
                          onClick={() => setLightboxImage({ url: effectiveAttachmentUrl!, name: cleanFileName })}
                          className="block rounded-xl overflow-hidden group relative bg-black/5 cursor-zoom-in"
                        >
                          <img
                            src={effectiveAttachmentUrl}
                            alt={cleanFileName}
                            className="max-h-52 w-full rounded-xl object-cover hover:scale-[1.02] transition-transform duration-200"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors flex items-center justify-center">
                            <span className="opacity-0 group-hover:opacity-100 transition-opacity bg-black/60 text-white text-[10px] font-medium px-2 py-1 rounded-md">
                              Phóng to
                            </span>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => effectiveAttachmentUrl && handleDownloadFile(effectiveAttachmentUrl, cleanFileName)}
                          disabled={!effectiveAttachmentUrl || downloadingUrl === effectiveAttachmentUrl}
                          className={`w-full text-left flex items-center gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
                            isMe
                              ? 'bg-white/10 hover:bg-white/20 border-white/20 text-white'
                              : 'bg-white hover:bg-slate-50 border-slate-200/90 text-slate-800'
                          }`}
                        >
                          <div className="p-2 rounded-lg bg-white shadow-2xs shrink-0">
                            {getFileIcon(cleanFileName)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate max-w-[160px]">
                              {cleanFileName}
                            </p>
                            <p className={`text-[10px] ${isMe ? 'text-white/80' : 'text-slate-500'}`}>
                              {downloadingUrl === effectiveAttachmentUrl ? 'Đang tải xuống...' : 'Nhấn để tải về'}
                            </p>
                          </div>
                          <div className={`p-1.5 rounded-lg shrink-0 ${isMe ? 'bg-white/20' : 'bg-slate-100'}`}>
                            {downloadingUrl === effectiveAttachmentUrl ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                          </div>
                        </button>
                      )}
                    </div>
                  )}

                  {displayContent && (
                    <p className="whitespace-pre-wrap break-words leading-relaxed">
                      {displayContent}
                    </p>
                  )}
                </div>
                <span className="text-[10px] text-slate-400 mt-1 px-1">
                  {msg.sentAt
                    ? new Date(msg.sentAt).toLocaleTimeString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''}
                </span>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Selected File Preview */}
      {selectedFile && (
        <div className="mx-3 mb-2 p-2 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-between text-xs text-slate-700 shrink-0">
          <div className="flex items-center gap-2 truncate">
            {selectedFile.type.startsWith('image/') ? (
              <ImageIcon className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <FileText className="w-4 h-4 text-primary-600 shrink-0" />
            )}
            <span className="truncate font-medium text-[11px]">{selectedFile.name}</span>
            <span className="text-[10px] text-slate-400 shrink-0">
              ({(selectedFile.size / 1024).toFixed(0)} KB)
            </span>
          </div>
          <button
            type="button"
            onClick={handleRemoveFile}
            className="text-slate-400 hover:text-rose-500 p-0.5 rounded-full hover:bg-slate-200 transition-colors cursor-pointer ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Message & Attachment Input */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-slate-100 bg-slate-50/50 shrink-0">
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          className="hidden"
          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.txt,.py,.java,.js,.ts,.cpp,.c,.sql,.json"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            title="Đính kèm hình ảnh hoặc tài liệu"
            className="p-2.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-500 hover:text-primary-700 disabled:opacity-50 rounded-xl transition-all shadow-2xs cursor-pointer shrink-0"
          >
            <Paperclip className="w-4 h-4" />
          </button>
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isUploading}
            placeholder="Nhập tin nhắn hoặc đính kèm..."
            className="flex-1 bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs md:text-sm text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all shadow-2xs"
          />
          <button
            type="submit"
            disabled={(!inputText.trim() && !selectedFile) || isUploading}
            className="p-2.5 bg-primary-700 hover:bg-primary-800 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl transition-all shadow-xs cursor-pointer shrink-0"
          >
            {isUploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </div>
      </form>

      {/* In-app Image Lightbox Modal rendered via Portal above controls bar */}
      {lightboxImage &&
        createPortal(
          <div
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-[9999] bg-black/85 flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in duration-150 cursor-zoom-out"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl max-h-[90vh] flex flex-col items-center cursor-default"
            >
              <div className="absolute -top-11 right-0 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadFile(lightboxImage.url, lightboxImage.name || 'image.png')
                  }
                  title="Tải ảnh về"
                  className="p-1.5 rounded-full bg-white/20 hover:bg-white/35 text-white transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  title="Đóng"
                  className="p-1.5 rounded-full bg-white/20 hover:bg-white/35 text-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <img
                src={lightboxImage.url}
                alt={lightboxImage.name || 'Ảnh chi tiết'}
                className="max-h-[82vh] max-w-full rounded-2xl object-contain shadow-2xl"
              />
              {lightboxImage.name && (
                <p className="text-xs text-white/80 font-medium mt-2">{lightboxImage.name}</p>
              )}
            </div>
          </div>,
          document.body,
        )}
    </aside>
  );
};
